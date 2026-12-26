// Antonov An-225 Mriya (UR-82060) flight deck, built procedurally in the body frame inside the nose of the exterior
// model (docs/AN225_COCKPIT.md). The skin of the model is the cabin wall (its back faces are shaded as lining by the
// livery shader; windscreen / side windows are cut out there and in the shadow pass), everything else is here:
//   main panel   captain / F/O analogue flight instruments (KUS ASI km/h, PKP-77 ADI, VD altimeter m, VAR VSI m/s,
//                PNP-72 HSI, UGR RMI, AUASP AoA/g, radio altimeter, clock), centre panel: 6 x (N1, N2, EGT, fuel flow)
//                for the six D-18T, gear mimic + lever, flap / slat indicator, colour CRT (engine / nav page)
//   glareshield  ABSU-200 autopilot control panel (AP, HDG, NAV, APP, ALT, V/S, speed / A/T), master warning lamps
//   pedestal     6 thrust levers + reverse levers, 6 fuel shut-off (stop-cock) levers, spoiler + flap levers, stab
//                trim, parking brake, NAV / COM / transponder control panels
//   overhead     electrics (batteries, generators 1-6, APU), engine start 1-6, ignition, lights, anti-ice, pitot heat
//   engineer     big systems panel behind the F/O (fuel synoptic + quantity, hydraulics x4, electrics, APU, pumps),
//   navigator / radio operator stations behind the captain, crew seats, yokes, pedals
// Six engines on two simulated sides (JetSystems): each side's engine drives three; per-engine stop-cocks and starts
// are kept here (spool factor per engine), and the per-engine thrust is scaled after sys.update (engine-out works).
// Same interface as B737Cockpit: load(progress), update(dt, r, inside), pointer(type, ray, e), guide(prefix).
import * as THREE from 'three';
import { batchStatic } from '../../f22/lod.js';
import { rbox, FONT } from '../../f22/cockpitParts.js';
import { GaugeSet, D, INK, DIM, YEL, RED_, GRN_, ORG as ORG_, makeADI, makeHSI } from './an225Gauges.js';
import { pitMats, panel, gaugeBezel, LampBank, SwitchBank, KnobBank, COL, mergeSimple } from './an225PitParts.js';
import { Dense, LAMP_TXT } from './an225Dense.js';
import { occupancy, detailPainter } from './an225Detail.js';
import { An225FGDeck } from './an225FGDeck.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const KMH = 1.852, M_FT = 0.3048;
// layout (body metres; captain eye ~(-0.62, 2.26, -27.82))
export const PIT = {
  floor: 1.02,
  panel: { y: 1.69, z: -28.78, tilt: 14 * DEG, h: 0.66, cw: 0.76, sw: 0.94 },
  pedestal: { z0: -28.66, z1: -27.6, w: 0.5, top: 1.42 },
  seatX: 0.62, seatZ: -27.74,
  // pass 3 (photo match, _shots/an225match): the pilots' area (panel, glareshield, pedestal, side consoles, seats, yokes)
  // sits 0.57 m further into the nose than the pass-1 layout; it is built in local coordinates inside a group offset by dz
  dz: -0.57,
  eye: [-0.62, 2.26, -28.53],
};

export class An225Cockpit {
  constructor({ ac, sys, fm, world, renderer }) {
    Object.assign(this, { ac, sys, fm, world, renderer });
    this.group = new THREE.Group();
    this.group.name = 'an225-pit';
    this.root = this.group;
    this.hits = [];
    this.anims = [];
    this.dyn = new Set();
    this.inside = false;
    // local systems without a JetSystems counterpart
    this.eng6 = [0, 1, 2, 3, 4, 5].map(() => ({ cock: false, started: false, spool: 0, startT: 0 }));
    this.gens = [false, false, false, false, false, false];
    this.apu = { master: false, run: 0, starting: false, bleed: false };
    this.pumps = [false, false, false, false]; // fuel boost pumps groups
    this.hydPumps = [true, true, true, true]; // engine-driven pump switches (systems 1-4)
    this.antiIce = { eng: false, wing: false, window: false };
    this.at = { on: false, i: 0 };
    this.absu = { spd: 450, hdg: 0, altM: 3000, vs: 0 }; // km/h, deg, m, m/s (Soviet units on the panel)
    this.vsMode = false;
    this.lampTest = false;
    this.panelLt = true;
    this.floodLt = true; // glareshield floods on at night (warm, dimmable in the real ship): panels never read flat-black
    this.radioPage = 0;
    this.crtPage = 0;
    this.yokesHidden = false;
    // FG exterior: FG flight-deck parts left out where ours are better (the FG throttle box is a 37 cm toy without
    // fuel / reverse levers; FG seats, overhead and engineer desk are flat textured blocks without controls)
    const q = globalThis.location?.search || '';
    this.fgDrop = /[?&]an225pit=fgonly/.test(q) ? null : /^throttlebox\||^panel\|(seat|seatblock|Engineer|overhead)$|^interior\|(planchet|CP-Bulkheads)$/;
  }

  async load(progress = () => {}) {
    progress(0.1, 'An-225 kokpiti kuruluyor…');
    const g = this.group;
    this.ac.root.add(g);
    // FG exterior (An225FgAircraft): the whole deck moves into the FG nose (its main panel onto the FG panel place)
    const po = this.ac.pitOffset || [0, 0, 0];
    g.position.set(po[0], po[1], po[2]);
    this.ac.root.updateMatrixWorld(true);
    this.M = pitMats();
    this.G = new GaugeSet({ renderer: this.renderer });
    this.lamps = new LampBank();
    this.sw = new SwitchBank();
    this.kn = new KnobBank();
    this.Dn = new Dense(this);
    // design eye: ~0.8 m from the main panel, glareshield edge ~12 deg below the horizon (over-nose view)
    const eye = [PIT.eye[0] + po[0], PIT.eye[1] + po[1], PIT.eye[2] + po[2]];
    this.ac.eye.set(...eye);
    if (this.ac.seats) { this.ac.seats[0].eye.set(...eye); this.ac.seats[1].eye.set(-eye[0], eye[1], eye[2]); }
    this.ac.viewPitch = -15 * DEG;
    // pilots' area: local coordinates of the pass-1 layout, shifted forward by PIT.dz (hits stay children of the root)
    const fwd = new THREE.Group(); fwd.name = 'an225-fwd'; fwd.position.set(0, 0, PIT.dz); g.add(fwd); fwd.updateMatrixWorld(true);
    this.group = fwd;
    this._shellFwd();
    progress(0.3, 'Ana panel…');
    // main panel: the FlightGear AN-225-Mrija 3D panel (an225FGDeck.js) unless ?an225pit=proc
    this.useFG = !/[?&]an225pit=proc/.test(globalThis.location?.search || '');
    if (this.useFG) this._mainPanelFG(); else this._mainPanel();
    this._glareshield();
    progress(0.5, 'Orta konsol…');
    this._pedestal();
    this._pilotSeats();
    this._yokes();
    // overhead: hung lower and steeper than pass 1 (front edge at the windscreen header ~2.5 m, top into the ceiling)
    const ovh = new THREE.Group(); ovh.name = 'an225-ovh'; g.add(ovh);
    ovh.rotation.x = -10 * DEG;
    const oc = new THREE.Vector3(0, 3.12, -28.55).applyEuler(ovh.rotation);
    ovh.position.set(0, 2.72, -28.93).sub(oc); ovh.updateMatrixWorld(true);
    this.group = ovh;
    this._overhead();
    this.group = g;
    this._shell();
    if (!this.ac.fgModel) this._windowPosts(); // FG exterior: the FG nose's own window frames
    progress(0.65, 'Uçuş mühendisi paneli…');
    this._engineer();
    this._engEnd();
    this._navStations();
    this._seats();
    if (this.useFG) {
      progress(0.75, 'FlightGear ana paneli…');
      try { this.fgDeck = await new An225FGDeck(this).load(); this.dyn.add(this.fgDeck.fg.model); } catch (e) { console.warn('An-225 FG panel unavailable', e); this.fgDeck = null; }
    }
    if (this.fgDeck && /[?&]an225pit=fgonly/.test(globalThis.location?.search || '')) this._fgOnly = true; // debug: FG deck alone
    progress(0.8, 'Göstergeler…');
    g.updateMatrixWorld(true);
    this.G.finalize(g);
    this.lamps.finalize(g);
    this.sw.finalize(g);
    this.kn.finalize(g);
    for (const o of [this.G.glass, ...this.G.faceMeshes, this.G.hubs, ...this.G.needleSets.map((s) => s.im), this.G.winMesh, this.lamps.mesh, this.lamps.capMesh, this.sw.im, this.kn.im, this.kn.ip]) if (o) this.dyn.add(o);
    for (const c of this.G.cards) this.dyn.add(c.mesh);
    for (const h of this.hits) this.dyn.add(h);
    // shadows: big pieces cast, everything receives
    const bb = new THREE.Box3(), sz = new THREE.Vector3();
    g.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; if (!o.isInstancedMesh) o.castShadow = o.visible && bb.setFromObject(o).getSize(sz).length() > 0.15; } });
    try { this.batch = batchStatic(g, this.dyn); } catch (e) { console.warn('An-225 pit batching skipped', e); }
    // lever / yoke pivots: their meshes merged per material inside each pivot
    for (const p of this.pivots || []) try { batchStatic(p); } catch { /* keep */ }
    // highlight boxes
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.9, depthTest: false }));
    this.guideBox = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthTest: false }));
    for (const b of [this.highlight, this.guideBox]) { b.matrixAutoUpdate = false; b.visible = false; b.renderOrder = 10; g.add(b); }
    // night: panel flood (warm white) + overhead dome
    this.floods = [[-0.62, 2.05, -29.0], [0.62, 2.05, -29.0], [0, 2.0, -28.65], [1.15, 2.6, -26.1], [-1.15, 2.6, -26.0]].map((p, i) => {
      const l = new THREE.PointLight(0xffe0bc, 0, i < 3 ? 1.6 : 2.2, 2); l.position.set(...p); g.add(l); return l;
    });
    this.dome = new THREE.PointLight(0xfff0dc, 0, 4.5, 1.6); this.dome.position.set(0, 2.92, -27.0); g.add(this.dome);
    this._bindSceneEnv(this.G.faceMeshes[0]);
    this._patchThrust();
    this.sys.an225 = this; // checklist access to the per-engine / APU state
    const st = this.sys.state;
    this.absu.hdg = st.ap?.hdgBug ?? 0;
    this.absu.altM = Math.round(((st.ap?.altTarget ?? 10000) * M_FT) / 50) * 50;
    if (this._fgOnly) for (const c of g.children) if (c !== this.fgDeck.fg.model && !c.isLight) c.visible = false;
    g.visible = false;
    progress(1, 'An-225 kokpiti hazır');
    return this;
  }

  setVisible(v) { this.group.visible = !!v; }

  // three.js uses scene.environmentIntensity for every material when the env comes from scene.environment: bind it
  // per material so the authored (low) values apply (the satin panels would wash out to grey otherwise)
  _bindSceneEnv(anchor) {
    const list = [], seen = new Set();
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      for (const mt of [].concat(o.material)) { if (!mt || seen.has(mt) || mt.envMapIntensity === undefined || mt.envMap) continue; seen.add(mt); list.push([mt, mt.envMapIntensity]); }
    });
    anchor.frustumCulled = false;
    anchor.onBeforeRender = (r, scene) => {
      const env = scene.environment, k = scene.environmentIntensity ?? 1;
      if (env === this._envTex && k === this._envK) return;
      const swap = env !== this._envTex;
      this._envTex = env; this._envK = k;
      for (const [mt, base] of list) { mt.envMap = env; mt.envMapIntensity = base * k; if (swap) mt.needsUpdate = true; }
    };
  }

  // per-engine thrust: JetSystems gives each side's three engines the same thrust; scale by each engine's spool
  _patchThrust() {
    const sys = this.sys, self = this;
    if (sys._an225Patched) return;
    sys._an225Patched = true;
    const orig = sys.update.bind(sys);
    sys.update = function (dt, env) {
      const out = orig(dt, env);
      const thr = self.fm.jetThrust;
      if (Array.isArray(thr) && thr.length === 6) {
        for (let k = 0; k < 6; k++) { const f = self.eng6[k].spool; if (f < 0.999) thr[k] *= clamp(f, 0, 1); }
        // reverse on engines 2-5 only; 1 and 6 stay at (forward) idle [S7]
        if ((sys.eng?.[0]?.rev || 0) > 0.02 || (sys.eng?.[1]?.rev || 0) > 0.02) { thr[0] = Math.max(0, thr[0]) * 0 + 4000 * self.eng6[0].spool; thr[5] = 4000 * self.eng6[5].spool; }
      }
      return out;
    };
  }

  // ------------------------------------------------------------------------------------------------- helpers
  // frame at a body position, Euler (rx, ry, rz) order YXZ
  _frame(pos, rx = 0, ry = 0, rz = 0, parent = this.group) {
    const o = new THREE.Group();
    o.position.set(...pos);
    o.rotation.set(rx, ry, rz, 'YXZ');
    parent.add(o);
    o.updateMatrixWorld(true);
    return o;
  }

  _anchor(parent, x, y, z = 0) { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); o.updateMatrixWorld(true); return o; }

  // invisible hit box at an anchor-local point, oriented like the anchor
  _hit(anchor, x, y, size, ctl, z = 0.01) {
    const me = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
    this.root.updateMatrixWorld(true);
    anchor.updateMatrixWorld(true);
    const m = new THREE.Matrix4().copy(this.root.matrixWorld).invert().multiply(anchor.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(x, y, z));
    m.decompose(me.position, me.quaternion, new THREE.Vector3());
    me.scale.set(...size);
    me.updateMatrix();
    me.userData.ctl = ctl;
    this.root.add(me);
    this.hits.push(me);
    return me;
  }

  _click() { this.clicked = (this.clicked || 0) + 1; }

  // toggle switch on a panel: label(state), guide id, get / set
  _switch(anchor, x, y, label, get, set, { guide, positions, names = ['OFF', 'ON'], guard = false } = {}) {
    this.sw.add(anchor, x, y, get, { positions });
    if (guard) this._guard(anchor, x, y);
    const n = names.length;
    const ctl = { label: () => `${label}: ${names[typeof get() === 'number' ? get() : get() ? 1 : 0] ?? ''}`, guide, get,
      click: (p) => { const v = get(); if (typeof v === 'number') set(clamp(v + (p?.y > 0 ? 1 : -1), 0, n - 1)); else set(!v); this._click(); },
      wheel: (d) => { const v = get(); if (typeof v === 'number') set(clamp(v + d, 0, n - 1)); else set(d > 0); } };
    this._hit(anchor, x, y, [0.026, 0.034, 0.03], ctl);
    return ctl;
  }

  _guard(anchor, x, y) {
    const m = this.M.red, g = new THREE.Group();
    for (const sx of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.0015, 0.026, 0.014), m); b.position.set(sx * 0.009, 0, 0.007); g.add(b); }
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.0195, 0.0015, 0.014), m); t.position.set(0, 0.013, 0.007); g.add(t);
    g.position.set(x, y, 0); anchor.add(g);
  }

  // lit push button (legend on the cap), click -> fn
  _button(anchor, x, y, text, label, click, { guide, lit = () => false, kind = 'green', w = 0.026, h = 0.018 } = {}) {
    this.lamps.add(anchor, x, y, w, h, text, kind, lit, { button: true, z: 0.0062 });
    const ctl = { label, guide, click: () => { click(); this._click(); } };
    this._hit(anchor, x, y, [w * 1.2, h * 1.3, 0.03], ctl);
    return ctl;
  }

  // rotary knob: step(d) on wheel / click (right half +, left half -) / vertical drag
  _knob(anchor, x, y, label, step, { guide, r = 0.011, big = false, get } = {}) {
    let ang = 0;
    this.kn.add(anchor, x, y, r, () => (get ? get() : ang), { big });
    const turn = (d, e) => { step(d * (e?.shiftKey ? 10 : 1)); ang += d * 0.25; };
    const ctl = { label, guide, cursor: 'ew-resize', wheel: (d, e) => turn(d, e), click: (p, e) => { turn(p?.x > 0 ? 1 : -1, e); this._click(); }, drag: (dy) => { if (dy) turn(dy < 0 ? 1 : -1); } };
    this._hit(anchor, x, y, [r * 2.8, r * 2.8, 0.035], ctl);
    return ctl;
  }

  _gauge(anchor, x, y, r, opts) {
    const a = this._anchor(anchor, x, y, 0.004);
    const bz = gaugeBezel(r); bz.position.set(x, y, 0.001); anchor.add(bz);
    return this.G.add(a, r, opts);
  }

  _pivot(parent, pos) { const p = new THREE.Group(); p.position.set(...pos); parent.add(p); (this.pivots ||= []).push(p); this.dyn.add(p); return p; }

  // painter for a slab about to be added to anchor at (ox, oy): fills the free area with printed sub-plates (an225Detail.js)
  _paint(anchor, w, h, legends = [], { ox = 0, oy = 0, density = 0.85, seed } = {}) {
    const rects = occupancy(this, anchor, w + 2 * Math.abs(ox), h + 2 * Math.abs(oy), legends).map(([a, b, c, d]) => [a - ox, b - oy, c - ox, d - oy]);
    return detailPainter(rects, { seed: seed ?? (this._pseed = (this._pseed || 3) + 1), density });
  }

  // extra small 3D dials in the free squares of a slab (rows of small instruments as in photo an225_03)
  _fillGauges(anchor, w, h, legends = [], { r = 0.026, max = 12, edge = 0.04 } = {}) {
    const rects = occupancy(this, anchor, w, h, legends), c = 0.005, nx = Math.floor(w / c), ny = Math.floor(h / c), occ = new Uint8Array(nx * ny);
    const mark = ([x0, y0, x1, y1], pad) => { for (let j = Math.max(0, Math.floor((y0 - pad + h / 2) / c)); j <= Math.min(ny - 1, Math.ceil((y1 + pad + h / 2) / c)); j++) for (let i = Math.max(0, Math.floor((x0 - pad + w / 2) / c)); i <= Math.min(nx - 1, Math.ceil((x1 + pad + w / 2) / c)); i++) occ[j * nx + i] = 1; };
    for (const rc of rects) mark(rc, 0.004);
    const side = Math.ceil((r * 2.5) / c), e = Math.ceil(edge / c);
    let n = 0;
    for (let j = ny - e - side; j >= e && n < max; j -= 2) for (let i = e; i <= nx - e - side && n < max; i += 2) {
      let ok = true; for (let b = j; b < j + side && ok; b++) for (let a = i; a < i + side; a++) if (occ[b * nx + a]) { ok = false; break; }
      if (!ok) continue;
      const x = (i + side / 2) * c - w / 2, y = (j + side / 2) * c - h / 2;
      this.Dn.gauge(anchor, x, y, r, 2 + ((n * 5 + i) % 14));
      mark([x - r * 1.2, y - r * 1.2, x + r * 1.2, y + r * 1.2], 0.004); n++;
    }
    return n;
  }

  _text(anchor, x, y, txt, s = 0.008) { (anchor.userData.legends ||= []).push({ t: txt, x, y, s }); }

  // ------------------------------------------------------------------------------------------------- shell
  // pilots' area shell (local coordinates inside the forward group): raised floor, pedal recess, side consoles, tiller
  _shellFwd() {
    const M = this.M, g = this.group, F = PIT.floor;
    // raised pilots' floor (grey ribbed rubber) ending in a metal step nosing ~0.15 m aft of the seat rails (photo an225_03)
    const pf = rbox(2.9, 0.05, 1.75, 0.01, M.rubber); pf.position.set(0, F + 0.0, -28.55); g.add(pf);
    const nose = rbox(1.0, 0.03, 0.05, 0.006, M.metal); nose.position.set(0, F + 0.02, -27.66); g.add(nose);
    for (const s of [-1, 1]) { const n2 = rbox(0.5, 0.03, 0.05, 0.006, M.metal); n2.position.set(s * 0.85, F + 0.02, -27.66); g.add(n2); }
    for (let i = 0; i < 2; i++) for (const dx of [-0.2, 0.2]) { const st = rbox(0.035, 0.02, 1.0, 0.004, M.metal); st.position.set((i ? 0.62 : -0.62) + dx, F + 0.03, -27.95); g.add(st); }
    // footwell / nose bulkhead under the panel (pedal recess)
    const fw = rbox(2.9, 0.55, 0.05, 0.01, M.panelDark); fw.position.set(0, F + 0.27, -29.05); g.add(fw);
    const knee = rbox(2.7, 0.06, 0.32, 0.015, M.panelDark); knee.position.set(0, PIT.panel.y - PIT.panel.h / 2 - 0.02, -28.86); g.add(knee);
    // side consoles under the side windows
    for (const s of [-1, 1]) {
      const sc = rbox(0.42, 0.55, 1.6, 0.02, M.console); sc.position.set(s * 1.38, F + 0.27, -28.0); g.add(sc);
      const top = this._frame([s * 1.33, F + 0.555, -28.0], -Math.PI / 2, 0, 0);
      const leg = s < 0 ? [{ t: 'УПРАВЛЕНИЕ ПЕРЕДНЕЙ ОПОРОЙ', x: 0, y: 0.5, s: 0.011 }, { t: 'КИСЛОРОД', x: 0, y: -0.3, s: 0.012 }, { t: 'ПОДСВЕТ', x: 0.08, y: -0.55, s: 0.009 }]
        : [{ t: 'КИСЛОРОД', x: 0, y: -0.3, s: 0.012 }, { t: 'ПОДСВЕТ', x: -0.08, y: -0.55, s: 0.009 }, { t: 'СПУ', x: 0, y: 0.35, s: 0.012 }];
      const p = panel(0.32, 1.5, { color: COL.console, legends: leg, depth: 0.012, px: 1100, paint: this._paint(top, 0.32, 1.5, leg, { density: 0.6 }) }); p.rotation.z = Math.PI / 2 * 0; top.add(p);
      this._sideTop = this._sideTop || {}; this._sideTop[s] = top;
      // oxygen mask stowage box
      const ox = rbox(0.16, 0.08, 0.2, 0.02, M.dark); ox.position.set(s * 1.36, F + 0.6, -27.55); g.add(ox);
      // window sill / handrail
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.3, 10), M.steel); rail.rotation.x = Math.PI / 2; rail.position.set(s * 1.62, 2.05, -28.1); g.add(rail);
    }
    // nosewheel steering handwheel (captain's left console) - steering is on the rudder pedals / tiller (fm._steer)
    {
      const p = this._pivot(g, [-1.33, F + 0.6, -28.45]);
      const w = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.011, 8, 28), M.black); w.rotation.x = -Math.PI / 2 + 0.2; p.add(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.04, 12), M.steel); p.add(hub);
      const knobT = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10), M.black); knobT.position.set(0.06, 0.03, 0); p.add(knobT);
      this.tiller = p;
      this._hit(this._anchor(g, -1.33, F + 0.6, -28.45), 0, 0, [0.18, 0.08, 0.18], { label: 'Burun dikmesi direksiyonu (УПРАВЛЕНИЕ ПЕРЕДНЕЙ ОПОРОЙ) — dümen pedalları / tiller ile döner' }, 0);
    }
  }

  // ------------------------------------------------------------------------------------------------- shell
  _shell() {
    const M = this.M, g = this.group, F = PIT.floor;
    // dark-blue carpet over the upper-deck floor (aisle between the crew stations)
    const floor = rbox(3.3, 0.04, 5.4, 0.01, M.floor); floor.position.set(0, F - 0.02, -26.55); g.add(floor);
    // aft bulkhead with the door to the relief crew compartment, coat hooks, fire extinguisher
    const bulk = panel(3.0, 1.9, { color: COL.lining, depth: 0.03, px: 400, screws: false, legends: [{ t: 'ОГНЕТУШИТЕЛЬ', x: 1.0, y: -0.35, s: 0.03 }, { t: 'АВАРИЙНЫЙ ВЫХОД', x: -0.1, y: 0.62, s: 0.035 }] });
    bulk.position.set(0, F + 0.95, -24.05); bulk.rotation.y = Math.PI; g.add(bulk);
    const door = rbox(0.75, 1.75, 0.05, 0.02, M.panelDark); door.position.set(-0.1, F + 0.9, -24.1); g.add(door);
    const dh = rbox(0.12, 0.025, 0.04, 0.01, M.metal); dh.position.set(0.2, F + 0.95, -24.15); g.add(dh);
    const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.45, 14), M.red); ext.position.set(1.0, F + 0.45, -24.15); g.add(ext);
    // cream ceiling liner (flat, ~2.0 m above the floor, photo an225_03 / an124_08) with seams, a dome light and vents;
    // it meets the top of the overhead panel at the front
    const ceil = panel(2.06, 4.55, { color: '#cfcbbd', depth: 0.02, px: 360, wear: 0.25, r: 0.02, shade: { left: 0.06, right: 0.06, top: 0.02, amount: 0.25 },
      marks: [0.9, 1.75, 2.6, 3.45].map((y) => ({ type: 'line', x0: -1.03, y0: y - 2.275, x1: 1.03, y1: y - 2.275, c: '#8f8c80', lw: 0.004 })).concat([{ type: 'line', x0: 0, y0: -2.27, x1: 0, y1: 2.27, c: '#9a978b', lw: 0.003 }]) });
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 3.07, -26.33); g.add(ceil);
    // header liner: from the ceiling front down to the windscreen top, tapering with the forehead (closes the gap over
    // the overhead panel, photo an225_03: cream header with a seam)
    {
      const sh = new THREE.Shape(); sh.moveTo(-1.02, 0); sh.lineTo(1.02, 0); sh.lineTo(0.62, 1.0); sh.lineTo(-0.62, 1.0); sh.closePath();
      const geo = new THREE.ShapeGeometry(sh); geo.rotateX(Math.PI / 2);
      const A0 = new THREE.Vector3(0, 3.065, -28.58), A1 = new THREE.Vector3(0, 2.84, -29.5), len = A0.distanceTo(A1);
      geo.scale(1, 1, len);
      const me = new THREE.Mesh(geo, M.lining); me.position.copy(A0); me.rotation.x = -Math.atan2(A0.y - A1.y, A0.z - A1.z) + Math.PI; g.add(me);
      me.material.side = THREE.DoubleSide;
    }
    this.domeMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.3, emissive: 0xfff3dc, emissiveIntensity: 0 });
    for (const z of [-27.75, -25.9]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.03, 24), M.ivory); ring.position.set(0.0, 3.05, z); g.add(ring);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.07, 24), this.domeMat); lens.rotation.x = Math.PI / 2; lens.position.set(0.0, 3.033, z); g.add(lens);
    }
    for (const z of [-26.8, -25.0]) for (const s of [-1, 1]) { const v = rbox(0.12, 0.02, 0.08, 0.008, M.dark); v.position.set(s * 0.6, 3.055, z); g.add(v); }
  }

  // ------------------------------------------------------------------------------------------------- main panel
  _mainPanel() {
    const P = PIT.panel, g = this.group;
    const base = this._frame([0, P.y, P.z], -P.tilt);
    this.panelFrame = base;
    // centre slab (engines) + pilot slabs; built empty, legends collected then textured at the end
    const slabs = { c: this._anchor(base, 0, 0), l: this._anchor(base, -(P.cw / 2 + P.sw / 2 + 0.004), 0), r: this._anchor(base, P.cw / 2 + P.sw / 2 + 0.004, 0) };
    this.slabs = slabs;
    for (const s of [-1, 1]) this._pilotPanel(s > 0 ? slabs.r : slabs.l, s);
    this._centrePanel(slabs.c);
    // free squares -> extra small dials (live needles at rest), then textured slabs with the legends + printed detail
    for (const [k, a] of Object.entries(slabs)) this._fillGauges(a, k === 'c' ? P.cw : P.sw, P.h, a.userData.legends || [], { r: k === 'c' ? 0.024 : 0.027, max: k === 'c' ? 6 : 14 });
    for (const [k, a] of Object.entries(slabs)) {
      const w = k === 'c' ? P.cw : P.sw;
      const p = panel(w, P.h, { legends: a.userData.legends || [], ao: a.userData.ao || [], marks: a.userData.marks || [], depth: 0.03, px: 2000, paint: this._paint(a, w, P.h, a.userData.legends || [], { density: 0.95 }) });
      a.add(p);
    }
    // panel frame / coaming edge
    const edge = rbox(P.cw + 2 * P.sw + 0.06, 0.03, 0.06, 0.01, this.M.panelDark); edge.position.set(0, -P.h / 2 - 0.012, -0.01); base.add(edge);
  }

  // FG main panel mode: the procedural main panel is built into throw-away banks (its control logic / labels are kept
  // for the FG picks: this.mainCtls), its visuals and hit zones dropped; only the outboard ends beyond the FG panel
  // (2.02 m wide vs the 2.64 m procedural one) get filler slabs with the master warning / caution / lamp-test buttons
  _mainPanelFG() {
    const keep = { G: this.G, lamps: this.lamps, sw: this.sw, kn: this.kn, Dn: this.Dn };
    Object.assign(this, { G: new GaugeSet({ renderer: this.renderer }), lamps: new LampBank(), sw: new SwitchBank(), kn: new KnobBank() });
    this.Dn = new Dense(this);
    const h0 = this.hits.length, s0 = (this.screens || []).length, a0 = this.anims.length;
    this._mainPanel();
    Object.assign(this, keep);
    const old = this.hits.splice(h0);
    for (const h of old) h.parent?.remove(h);
    this.mainCtls = old.map((h) => h.userData.ctl).filter(Boolean);
    if (this.screens) this.screens.length = s0;
    this.anims.length = a0;
    this.panelFrame.parent.remove(this.panelFrame);
    this.panelFrame.traverse((o) => this.dyn.delete(o));
    // outboard filler slabs (same tilted plane), with the master warning / caution / lamp test / FD of the old slabs
    const P = PIT.panel, base = this._frame([0, P.y, P.z], -P.tilt);
    const ctl = (g) => this.mainCtls.find((c) => c.guide === g || String(typeof c.label === 'function' ? c.label() : c.label).startsWith(g));
    for (const s of [-1, 1]) {
      const w = 0.33, a = this._anchor(base, s * (1.01 + w / 2), 0.0);
      const leg = [{ t: s < 0 ? 'КОМАНДИР' : '2-Й ПИЛОТ', x: 0, y: -0.27, s: 0.0085 }];
      const L = { warn: ctl('Ana uyarı'), caut: ctl('Ana ikaz'), test: ctl('КОНТРОЛЬ ЛАМП'), fd: ctl('КОМАНДНЫЕ СТРЕЛКИ') };
      this._button(a, 0, 0.12, 'ОПАСНО', L.warn?.label || 'Ana uyarı', () => { this.warnAck = true; }, { kind: 'red', lit: () => this._masterWarn && !this.warnAck, w: 0.06, h: 0.032 });
      this._button(a, 0, 0.07, 'ВНИМАНИЕ', L.caut?.label || 'Ana ikaz', () => { this.cautAck = true; }, { kind: 'amber', lit: () => this._masterCaut && !this.cautAck, w: 0.06, h: 0.032 });
      this._button(a, -s * 0.06, 0.0, 'КОНТР.\nЛАМП', 'КОНТРОЛЬ ЛАМП — Lamba testi (1,5 s)', () => { this.lampTest = true; this._lampT = 1.5; }, { kind: 'white', w: 0.045, h: 0.026 });
      this._switch(a, s * 0.05, 0.0, 'КОМАНДНЫЕ СТРЕЛКИ — Uçuş direktörü (FD)', () => !!this.fdOn, (v) => { this.fdOn = v; }, { guide: s < 0 ? 'Flight director' : undefined });
      leg.push({ t: 'ДИР.', x: s * 0.05, y: 0.035, s: 0.0072 });
      this.Dn.gauge(a, 0, -0.11, 0.04, s < 0 ? 0 : 12, s < 0 ? (R) => (this.fm.controls.parkingBrake || this.fm.controls.brake > 0.1 ? 0.6 : 0.08) * (R.hydraulics ? 1 : 0.3) : (R) => (R.hydPress || 0) / 4000);
      leg.push({ t: s < 0 ? 'ТОРМОЗ' : 'Р ГИДР', x: 0, y: -0.165, s: 0.0068 });
      this._grille(a, 0, 0.22, 0.09, 0.06);
      a.add(panel(w, P.h * 0.95, { legends: leg, depth: 0.03, px: 900, paint: this._paint(a, w, P.h * 0.95, leg, { density: 0.9 }) }));
    }
  }

  _pilotPanel(a, s) {
    const cap = s < 0;
    const X = (x) => -s * x; // + = inboard (captain slab: +x toward the centre)
    const ao = (a.userData.ao ||= []);
    const L = (t, x, y, sz = 0.0085) => this._text(a, X(x), y, t, sz);
    const nav = cap ? 'nav1' : 'nav2';
    // caption lights (табло) across the top of the panel [S6]
    const r = () => this._r || {};
    const tabs = [['КРИТИЧ.\nРЕЖИМ', 'red', () => r().stickShaker], ['СКОРОСТЬ\nВЕЛИКА', 'red', () => r().overspeed], ['ОПАСНО\nЗЕМЛЯ', 'red', () => this._gpws],
      ['ЭШЕЛОН', 'amber', () => this._altAlert], ['СКОРОСТЬ\nМАЛА', 'amber', () => !this.fm.onGround && (r().ias || 999) < (this.fm.spec.vSpeeds?.vs0 ?? 105) * 1.15], ['ДВИГАТЕЛЬ\nОТКАЗ', 'red', () => this._engFail],
      ['ШАССИ', 'red', () => r().gearHorn || r().gear?.unsafe], ['МАРКЕР', 'white', () => !!(r().markers?.outer || r().markers?.middle || r().markers?.inner)]];
    tabs.forEach(([t, k, get], i) => this.lamps.add(a, X(-0.4 + i * 0.075), 0.298, 0.07, 0.028, t, k, get));
    // --- ADI PKP-77M (top centre, in front of the pilot) + HSI PNP-72 below ---
    const xADI = X(0.205);
    const adiA = this._anchor(a, xADI, 0.13, 0.004);
    const bz = gaugeBezel(0.078, true); bz.position.set(xADI, 0.13, 0.001); a.add(bz);
    const adi = makeADI(this.G, adiA, 0.078, () => (this.sys.ap.on || this.fdOn ? this.fdCmd : null));
    adiA.traverse((o) => { if (o !== adiA) this.dyn.add(o); });
    void adi;
    L('ПКП-77', 0.205, 0.235, 0.0075);
    const hsiA = this._anchor(a, xADI, -0.1, 0.004);
    const hb = gaugeBezel(0.074, true); hb.position.set(xADI, -0.1, 0.001); a.add(hb);
    makeHSI(this.G, hsiA, 0.074, {
      getHdg: (R) => R.heading, getCrs: () => this.sys.state[nav]?.obs || 0, getBug: () => this.sys.state.ap?.hdgBug || 0,
      getCdi: (R) => (R[nav]?.valid ? R[nav].cdi : null), getGs: (R) => (R[nav]?.gsValid ? R[nav].gs : null),
    });
    hsiA.traverse((o) => { if (o !== hsiA) this.dyn.add(o); });
    this._knob(a, xADI + X(-0.07), -0.188, `ЗПУ — Kurs ayarı ${cap ? 'NAV 1' : 'NAV 2'} (tekerlek ±1°, Shift ±10°)`, (d) => this.sys.set(`${nav}.obs`, wrap360((this.sys.state[nav]?.obs || 0) + d)), { guide: cap ? 'Course 1' : 'Course 2', r: 0.0085 });
    this._knob(a, xADI + X(0.07), -0.188, 'ЗК — Rota seçici / heading bug (tekerlek ±1°, Shift ±10°)', (d) => { this.absu.hdg = wrap360(this.absu.hdg + d); this.sys.set('ap.hdgBug', this.absu.hdg); }, { r: 0.0085 });
    L('ПНП-72', 0.205, -0.196, 0.0075);
    // --- USIM-1: IAS km/h (white sword) + target speed bug (orange, ПЗС) + Mach window ---
    const asiF = (v) => { const k = clamp(v, 0, 1000); return (k < 200 ? k / 200 * 40 : 40 + (k - 200) / 800 * 290) * DEG; };
    this._gauge(a, X(0.025), 0.14, 0.056, { name: 'USIM', needles: [{ get: (R) => asiF((R.ias || 0) * KMH), wide: true, len: 0.86, w: 0.12 }, { get: () => asiF(this.absu.spd), len: 0.98, w: 0.07, color: ORG_, z: -1 }],
      windows: [{ x: 0, y: -0.38, w: 0.5, h: 0.18, get: (R) => (R.mach || 0).toFixed(2).slice(1), color: '#f4e9c8' }],
      face: (gg) => {
        D.bg(gg);
        D.ticks(gg, asiF, 200, 1000, 10, 0.86, 0.93, 0.015); D.ticks(gg, asiF, 200, 1000, 50, 0.8, 0.93, 0.025); D.ticks(gg, asiF, 0, 200, 50, 0.84, 0.93, 0.02);
        D.nums(gg, asiF, [200, 300, 400, 500, 600, 700, 800, 900], 0.64, 0.14, INK, (v) => String(v / 100));
        D.arc(gg, asiF, 600, 1000, 0.95, 0.04, RED_);
        D.window(gg, 0, 0.38, 0.52, 0.2); D.text(gg, 'УСИМ', 0, -0.2, 0.1); D.text(gg, 'км/ч ×100', 0, 0.15, 0.08, DIM); D.text(gg, 'М', -0.36, 0.38, 0.1, DIM);
      } });
    L('СКОРОСТЬ', 0.025, 0.215);
    // --- UV-75-15 altimeter (metres): one needle per 1000 m + 5-digit drum "МЕТРЫ" + baro (mm Hg) ---
    const xAlt = X(0.385);
    this._gauge(a, xAlt, 0.075, 0.056, { name: 'UV', needles: [{ get: (R) => ((Math.max(0, R.altitude || 0) * M_FT % 1000) / 1000) * Math.PI * 2, len: 0.88, w: 0.075, wide: true, wrap: true }],
      windows: [{ x: 0, y: 0.3, w: 0.66, h: 0.2, get: (R) => String(Math.round(Math.max(0, (R.altitude || 0) * M_FT) / 10) * 10).padStart(5, '0'), drum: true },
        { x: 0, y: -0.42, w: 0.48, h: 0.16, get: () => String(Math.round((this.sys.state.altimeter?.baro ?? 29.92) * 25.4)), color: '#f4e9c8' }],
      face: (gg) => {
        D.bg(gg);
        const f = (v) => (v / 10) * Math.PI * 2;
        D.ticks(gg, f, 0, 9.8, 0.2, 0.86, 0.93, 0.018); D.ticks(gg, f, 0, 9, 1, 0.77, 0.93, 0.04);
        D.nums(gg, f, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 0.64, 0.17);
        D.window(gg, 0, -0.3, 0.68, 0.22); D.window(gg, 0, 0.42, 0.5, 0.18);
        D.text(gg, 'МЕТРЫ', 0, -0.08, 0.08, DIM); D.text(gg, 'мм рт.ст.', 0, 0.62, 0.075, DIM);
      } });
    L('ВЫСОТА', 0.385, 0.15);
    this._knob(a, xAlt + X(0.05), 0.075 - 0.05, `Р0 — Altimetre basınç ayarı (${cap ? 'kaptan' : 'yardımcı'}), tekerlek ±1 mm Hg`, (d) => { const b = (this.sys.state.altimeter?.baro ?? 29.92) + d * 0.03937; this.sys.set('altimeter.baro', b); }, { guide: cap ? 'Altimeter setting' : undefined, r: 0.0085 });
    // --- VSI: captain VSI/TRA (TCAS retrofit, m/s), F/O VR-75 emergency-descent variometer ---
    const lim = cap ? 30 : 75;
    const vsF = (v) => { const x = clamp(v, -lim, lim), k = Math.sign(x) * Math.pow(Math.abs(x) / lim, 0.6); return -Math.PI / 2 + k * 165 * DEG; };
    this._gauge(a, xAlt, -0.115, 0.05, { name: 'VSI', needles: [{ get: (R) => vsF((R.vsi || 0) * 0.00508), len: 0.86, w: 0.08, wide: true }],
      face: (gg) => {
        D.bg(gg);
        const st = cap ? [1, 2, 5, 10, 20, 30] : [5, 10, 20, 40, 75];
        D.ticks(gg, vsF, -lim, lim, cap ? 1 : 5, 0.86, 0.93, 0.015);
        for (const v of st) { D.ticks(gg, vsF, v, v, 1, 0.76, 0.93, 0.035); D.ticks(gg, vsF, -v, -v, 1, 0.76, 0.93, 0.035); }
        D.nums(gg, vsF, [0, ...st, ...st.map((v) => -v)], 0.62, 0.12, INK, (v) => String(Math.abs(v)));
        D.text(gg, cap ? 'VSI/TRA' : 'ВР-75', 0.28, -0.25, 0.09); D.text(gg, 'м/с', 0.28, 0.25, 0.09, DIM);
      } });
    L(cap ? 'ВЕРТ. СКОРОСТЬ' : 'ВР-75', 0.385, -0.04, 0.0075);
    // --- RMI-2B (card + ADF narrow / VOR wide needles) ---
    const xR = X(0.025);
    const rmiA = this._anchor(a, xR, -0.09, 0.004);
    const rb = gaugeBezel(0.05); rb.position.set(xR, -0.09, 0.001); a.add(rb);
    this.G.card(rmiA, 0.05 * 0.9, (gg) => { D.bg(gg); const f = (v) => v * DEG; D.ticks(gg, f, 0, 355, 5, 0.86, 0.94, 0.02); D.ticks(gg, f, 0, 330, 30, 0.78, 0.94, 0.04); for (let h = 0; h < 36; h += 3) { gg.save(); gg.rotate(h * 10 * DEG); D.text(gg, String(h), 0, -0.64, 0.16); gg.restore(); } }, (R) => -(R.heading || 0) * DEG);
    this.G.add(rmiA, 0.05, { hole: 0.9, needles: [
      { get: (R) => (R.adf?.valid ? (R.adf.bearing ?? R.adf.relBearing ?? 0) : 90) * DEG, len: 0.85, w: 0.06, color: YEL, wrap: true },
      { get: (R) => (R.nav2?.valid ? (R.nav2.radial ?? 0) + 180 - (R.heading || 0) : 135) * DEG, len: 0.8, w: 0.1, wrap: true, wide: true }],
      face: (gg) => { gg.fillStyle = '#0f1011'; gg.beginPath(); gg.arc(0, 0, 1, 0, Math.PI * 2); gg.arc(0, 0, 0.9, 0, Math.PI * 2, true); gg.fill(); gg.fillStyle = INK; gg.beginPath(); gg.moveTo(0, -0.9); gg.lineTo(-0.05, -1); gg.lineTo(0.05, -1); gg.fill(); } });
    L('РМИ', 0.025, -0.022);
    // --- UMS-1 (Mach + TAS) ---
    const machF = D.lin(0.2, 1.0, -135 * DEG, 135 * DEG), tasF = D.lin(200, 1100, -135 * DEG, 135 * DEG);
    this._gauge(a, X(-0.16), 0.14, 0.044, { name: 'UMS', needles: [{ get: (R) => machF(R.mach || 0), len: 0.86, w: 0.09, wide: true }, { get: (R) => tasF((R.tas || 0) * KMH), len: 0.62, w: 0.06, color: YEL }],
      face: (gg) => { D.bg(gg); D.ticks(gg, machF, 0.2, 1.0, 0.02, 0.86, 0.93, 0.015); D.ticks(gg, machF, 0.2, 1.0, 0.1, 0.77, 0.93, 0.03); D.nums(gg, machF, [0.2, 0.4, 0.6, 0.8, 1.0], 0.62, 0.14, INK, (v) => v.toFixed(1).replace('0.', '.'));
        D.ticks(gg, tasF, 200, 1100, 100, 0.4, 0.48, 0.02, YEL); D.text(gg, 'УМС', 0, 0.42, 0.11); D.text(gg, 'M / Vи', 0, -0.25, 0.09, DIM); } });
    L('M / Vист', -0.16, 0.205);
    // --- UAP-5-5 (angle of attack + g) ---
    const aoaF = D.lin(-5, 25, -120 * DEG, 120 * DEG);
    this._gauge(a, X(-0.33), 0.14, 0.042, { name: 'UAP', needles: [{ get: (R) => aoaF(R.alpha || 0), len: 0.86, w: 0.08, wide: true }, { get: () => aoaF(14), len: 0.94, w: 0.05, color: ORG_ }],
      windows: [{ x: 0, y: -0.42, w: 0.48, h: 0.18, get: (R) => (R.gload ?? 1).toFixed(1), color: '#f4e9c8' }],
      face: (gg) => { D.bg(gg); D.ticks(gg, aoaF, -5, 25, 1, 0.85, 0.93, 0.015); D.ticks(gg, aoaF, -5, 25, 5, 0.77, 0.93, 0.03); D.nums(gg, aoaF, [0, 10, 20], 0.6, 0.16); D.arc(gg, aoaF, 14, 25, 0.89, 0.07, ORG_); D.window(gg, 0, 0.42, 0.5, 0.2); D.text(gg, 'УАП', 0, -0.25, 0.11); D.text(gg, 'n', -0.33, 0.42, 0.1, DIM); } });
    L('α / n', -0.33, 0.2);
    // --- radio altimeter RV (0-750 m) ---
    const raF = (m) => { const x = clamp(m, 0, 750); return (x <= 100 ? x / 100 * 150 : 150 + (x - 100) / 650 * 150) * DEG; };
    this._gauge(a, X(-0.16), -0.06, 0.042, { name: 'RV', needles: [{ get: (R) => raF((R.agl ?? 2500) * M_FT), len: 0.86, w: 0.08, wide: true }, { get: () => raF(60), len: 0.94, w: 0.05, color: YEL }],
      face: (gg) => { D.bg(gg); D.ticks(gg, raF, 0, 100, 10, 0.84, 0.93, 0.025); D.ticks(gg, raF, 100, 700, 100, 0.8, 0.93, 0.03); D.nums(gg, raF, [0, 20, 50, 100, 200, 400, 700], 0.62, 0.13); D.text(gg, 'РВ', -0.25, 0.28, 0.12); D.text(gg, 'м', 0.25, 0.28, 0.1, DIM); } });
    L('ВЫСОТА РВ', -0.16, 0.0, 0.0075);
    // --- clock AChS-1 ---
    this._gauge(a, X(-0.33), -0.06, 0.04, { name: 'clock', needles: [{ get: () => { const d = new Date(); return ((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2; }, len: 0.55, w: 0.1, wrap: true, fast: true }, { get: () => { const d = new Date(); return (d.getMinutes() + d.getSeconds() / 60) / 60 * Math.PI * 2; }, len: 0.85, w: 0.06, wrap: true, fast: true }, { get: () => (new Date().getSeconds() / 60) * Math.PI * 2, len: 0.9, w: 0.025, color: RED_, wrap: true, fast: true }],
      face: (gg) => { D.bg(gg); const f = (v) => (v / 60) * Math.PI * 2; D.ticks(gg, f, 0, 59, 1, 0.88, 0.94, 0.015); D.ticks(gg, f, 0, 55, 5, 0.8, 0.94, 0.04); D.nums(gg, (v) => (v / 12) * Math.PI * 2, [12, 3, 6, 9], 0.62, 0.2); D.text(gg, 'АЧС-1', 0, 0.35, 0.09, DIM); } });
    // --- lower outboard: master lamps, lamp test, FD, brake pressure ---
    this._button(a, X(-0.36), -0.2, 'ОПАСНО', 'Ana uyarı (ОПАСНО, master warning) — sıfırla', () => { this.warnAck = true; }, { kind: 'red', lit: () => this._masterWarn && !this.warnAck, w: 0.05, h: 0.028 });
    this._button(a, X(-0.36), -0.24, 'ВНИМАНИЕ', 'Ana ikaz (ВНИМАНИЕ, master caution) — sıfırla', () => { this.cautAck = true; }, { kind: 'amber', lit: () => this._masterCaut && !this.cautAck, w: 0.05, h: 0.028 });
    this._button(a, X(-0.36), -0.28, 'КОНТР.\nЛАМП', 'КОНТРОЛЬ ЛАМП — Lamba testi (1,5 s)', () => { this.lampTest = true; this._lampT = 1.5; }, { kind: 'white', w: 0.04, h: 0.024 });
    this._switch(a, X(-0.27), -0.24, 'КОМАНДНЫЕ СТРЕЛКИ — Uçuş direktörü (FD)', () => !!this.fdOn, (v) => { this.fdOn = v; }, { guide: cap ? 'Flight director' : undefined });
    L('ДИР.', -0.27, -0.2, 0.0072);
    const brkF = D.lin(0, 250, -135 * DEG, 135 * DEG);
    this._gauge(a, X(-0.17), -0.24, 0.036, { name: 'brake', needles: [{ get: (R) => brkF((this.fm.controls.parkingBrake || this.fm.controls.brake > 0.1 ? 150 : 20) * (R.hydraulics ? 1 : 0.3)), len: 0.86, w: 0.09 }],
      face: (gg) => { D.bg(gg); D.ticks(gg, brkF, 0, 250, 25, 0.8, 0.93, 0.03); D.nums(gg, brkF, [0, 100, 200], 0.58, 0.17); D.text(gg, 'ТОРМОЗ', 0, 0.42, 0.12); D.text(gg, 'кгс/см²', 0, -0.3, 0.09, DIM); } });
    L(cap ? 'КОМАНДИР ВС' : '2-Й ПИЛОТ', 0, -0.318, 0.009);
    ao.push({ x: xADI, y: 0.13, w: 0.2, h: 0.2, r: 0.012, k: 0.6 }, { x: xADI, y: -0.1, w: 0.19, h: 0.19, r: 0.012, k: 0.6 });
    // louvred lamp-cover strips (табло grilles) like the photos, outboard top
    this._grille(a, X(-0.36), 0.22, 0.09, 0.05);
    this._grille(a, X(-0.36), -0.13, 0.09, 0.05);
    this._densePilot(a, s, X, L);
  }

  // black louvred grille (signal-lamp hoods / vents seen across the An-124/225 panels)
  _grille(a, x, y, w, h) {
    const g = new THREE.Group(); g.position.set(x, y, 0.002); a.add(g);
    const back = rbox(w, h, 0.006, 0.002, this.M.black); g.add(back);
    for (let i = 0; i < Math.floor(h / 0.009); i++) { const sl = rbox(w * 0.92, 0.0035, 0.008, 0.001, this.M.dark); sl.position.set(0, -h / 2 + 0.006 + i * 0.009, 0.004); sl.rotation.x = -0.5; g.add(sl); }
  }

  _centrePanel(a) {
    const L = (t, x, y, s = 0.0085) => this._text(a, x, y, t, s);
    const marks = (a.userData.marks ||= []);
    const r = () => this._r || {};
    // engine failure lamps 1-6 + fire
    for (let k = 0; k < 6; k++) this.lamps.add(a, -0.26 + k * 0.058, 0.298, 0.052, 0.026, `ОТКАЗ\nДВ ${k + 1}`, 'red', () => this._engOut?.[k]);
    this.lamps.add(a, 0.33, 0.298, 0.05, 0.026, 'ПОЖАР', 'red', () => false);
    // standby ADI AGR-74 + standby altimeter (upper left)
    const sA = this._anchor(a, -0.3, 0.17, 0.004);
    const sb = gaugeBezel(0.04); sb.position.set(-0.3, 0.17, 0.001); a.add(sb);
    const sadi = makeADI(this.G, sA, 0.04, () => null);
    sA.traverse((o) => { if (o !== sA) this.dyn.add(o); }); void sadi;
    L('АГР-74', -0.3, 0.225, 0.0072);
    this._gauge(a, -0.3, 0.06, 0.04, { name: 'stbyAlt', needles: [{ get: (R) => ((Math.max(0, R.altitude || 0) * M_FT % 1000) / 1000) * Math.PI * 2, len: 0.88, w: 0.08, wide: true, wrap: true }, { get: (R) => (Math.max(0, R.altitude || 0) * M_FT / 10000) * Math.PI * 2, len: 0.55, w: 0.12 }],
      face: (gg) => { D.bg(gg); const f = (v) => (v / 10) * Math.PI * 2; D.ticks(gg, f, 0, 9.5, 0.5, 0.86, 0.93, 0.02); D.ticks(gg, f, 0, 9, 1, 0.77, 0.93, 0.04); D.nums(gg, f, [0, 2, 4, 6, 8], 0.62, 0.18); D.text(gg, 'ВМ-15', 0, 0.35, 0.1, DIM); } });
    L('ВЫСОТА', -0.3, 0.11, 0.0072);
    // UPRT (thrust-lever angle 0-120 deg, 6 light columns) + UT (pressure ratio 1.0-1.6), yellow frame [S6, P1]
    const colX = (k, w) => -w / 2 + w * (k + 0.75) / 6.5;
    const stripFace = (title, lo, hi, step, fmtV, redFrom) => (g, w, h) => {
      const y0 = -h / 2 + 0.018, y1 = h / 2 - 0.022;
      g.strokeStyle = '#d9dcd6'; g.lineWidth = 0.0007;
      for (let v = lo; v <= hi + 1e-6; v += step) { const y = y0 + (v - lo) / (hi - lo) * (y1 - y0); g.beginPath(); g.moveTo(-w / 2 + 0.004, y); g.lineTo(-w / 2 + 0.012, y); g.stroke(); D.rtext(g, fmtV(v), -w / 2 + 0.019, y, 0.0055); }
      if (redFrom != null) { const y = y0 + (redFrom - lo) / (hi - lo) * (y1 - y0); g.strokeStyle = '#ff8a2a'; g.lineWidth = 0.0014; g.beginPath(); g.moveTo(-w / 2 + 0.024, y); g.lineTo(w / 2 - 0.003, y); g.stroke(); }
      for (let k = 0; k < 6; k++) { g.fillStyle = '#181a1b'; g.fillRect(colX(k, w) - 0.0045 + 0.012, y0, 0.009, y1 - y0); D.rtext(g, String(k + 1), colX(k, w) + 0.012, -h / 2 + 0.009, 0.006); }
      D.rtext(g, title, 0, h / 2 - 0.01, 0.0075);
    };
    const thrAng = () => 20 + (this.sys.state.engine?.throttle ?? 0) * 100; // ground idle 20 deg .. take-off 120 deg [S6]
    const mkBars = (w, h, get, col) => [0, 1, 2, 3, 4, 5].map((k) => ({ x: colX(k, w) + 0.012, y0: -h / 2 + 0.018, y1: h / 2 - 0.022, w: 0.0075, get: () => get(k), color: col }));
    const sw = 0.13, sh = 0.2;
    const upA = this._anchor(a, -0.15, 0.12, 0.0055);
    this.G.strip(upA, sw, sh, stripFace('УПРТ', 0, 120, 20, (v) => String(v), 115), mkBars(sw, sh, (k) => (this.eng6[k].spool > 0.05 || this._r?.powered ? thrAng() / 120 : 0), '#e8f2e4'));
    const pr = (k) => { const sd = k < 3 ? 0 : 1, n1 = (+r().n1?.[sd] || 0) * this.eng6[k].spool; return clamp((1 + 0.6 * Math.pow(clamp(n1 / 100, 0, 1.1), 2.2) - 1) / 0.6, 0, 1); };
    const utA = this._anchor(a, 0.0, 0.12, 0.0055);
    this.G.strip(utA, sw, sh, stripFace('УТ', 1.0, 1.6, 0.1, (v) => v.toFixed(1), 1.55), mkBars(sw, sh, (k) => (r().powered ? pr(k) : 0), '#9dffb0'));
    marks.push({ type: 'box', x: -0.075, y: 0.12, w: 0.31, h: 0.225, c: '#d8b21c', lw: 0.0016 });
    L('ТЯГА ДВИГАТЕЛЕЙ', -0.075, 0.245, 0.0075);
    // gear lever (black handle, red knob) + gear position lamps (nose / left / right groups)
    {
      const piv = this._pivot(a, [0.2, 0.12, 0.01]);
      const arm = rbox(0.012, 0.075, 0.012, 0.004, this.M.black); arm.position.set(0, 0, 0.03); piv.add(arm);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 10), this.M.red); knob.position.set(0, 0.038, 0.036); piv.add(knob);
      const slot = rbox(0.022, 0.13, 0.004, 0.003, this.M.black); slot.position.set(0.2, 0.12, 0.002); a.add(slot);
      const down = () => (this.fm.controls.gear ?? 1) >= 0.5;
      this._hit(a, 0.2, 0.12, [0.05, 0.13, 0.06], { label: () => `ШАССИ — İniş takımı kolu: ${down() ? 'ВЫПУЩЕНО (DOWN)' : 'УБРАНО (UP)'}`, guide: 'Gear lever', click: () => {
        if (this.fm.onGround && down()) { this.msg = 'Yerde takım toplanamaz (squat switch)'; return; }
        this.sys.set('gear.handle', down() ? 'UP' : 'DOWN'); this._click();
      } }, 0.04);
      this.anims.push(() => { piv.position.y = down() ? 0.085 : 0.155; piv.rotation.x = down() ? 0.3 : -0.3; });
      L('ВЫП', 0.2, 0.04, 0.0075); L('УБР', 0.2, 0.2, 0.0075); L('ШАССИ', 0.2, 0.225, 0.0085);
      const gp = (i) => (r().gear?.posEach?.[i] ?? this.fm.gearPos ?? 1);
      [['ПЕР', 0], ['ЛЕВ', 1], ['ПРАВ', 2]].forEach(([t, i], j) => {
        const x = 0.265 + j * 0.035;
        this.lamps.add(a, x, 0.17, 0.03, 0.022, t, 'green', () => gp(i) > 0.98);
        this.lamps.add(a, x, 0.14, 0.03, 0.022, t, 'red', () => gp(i) > 0.02 && gp(i) < 0.98);
      });
      this._button(a, 0.3, 0.075, 'ЗВУК', 'Takım uyarı kornasını sustur (ЗВУК ОТКЛ)', () => { try { this.sys.press('gear.hornMute'); } catch { /* */ } }, { kind: 'white', w: 0.03, h: 0.02 });
    }
    // red-ringed button (fire extinguishing test) - P1
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.004, 8, 20), this.M.red); ring.position.set(0.33, 0.02, 0.005); a.add(ring);
    this._button(a, 0.33, 0.02, '', 'ПОЖАР — yangın ihbar testi', () => { this.lampTest = true; this._lampT = 1.0; }, { kind: 'red', w: 0.014, h: 0.014 });
    // control-surface position indicator (SI-57 style: white bars on black) + flap / slat indicator [S6, S7]
    const s = this.fm.surf || {};
    const ciA = this._anchor(a, -0.16, -0.065, 0.0055);
    const cw = 0.15, ch = 0.075;
    const surfFace = (g, w, h) => {
      const names = ['РВ', 'РН', 'ЭЛ', 'ИНТ'];
      names.forEach((n, i) => { const x = -w / 2 + w * (i + 0.5) / 4; g.strokeStyle = '#8a8e8c'; g.lineWidth = 0.0006; g.beginPath(); g.moveTo(x - 0.01, 0); g.lineTo(x + 0.01, 0); g.stroke(); D.rtext(g, n, x, -h / 2 + 0.008, 0.0065); });
      D.rtext(g, 'ПОЛОЖЕНИЕ РУЛЕЙ', 0, h / 2 - 0.007, 0.0058);
    };
    const bx = (i) => -cw / 2 + cw * (i + 0.5) / 4;
    this.G.strip(ciA, cw, ch, surfFace, [
      { x: bx(0), y0: -0.024, y1: 0.026, w: 0.016, marker: 0.004, get: () => 0.5 + clamp(s.elevator || this.fm.surf?.elevator || 0, -1, 1) * 0.5 },
      { x: bx(1), y0: -0.024, y1: 0.026, w: 0.016, marker: 0.004, get: () => 0.5 + clamp(this.fm.surf?.rudder || 0, -1, 1) * 0.5 },
      { x: bx(2), y0: -0.024, y1: 0.026, w: 0.016, marker: 0.004, get: () => 0.5 + clamp(this.fm.surf?.aileron || 0, -1, 1) * 0.5 },
      { x: bx(3), y0: -0.024, y1: 0.026, w: 0.012, get: () => clamp(this.fm.speedbrakePos ?? this.fm.controls.speedbrake ?? 0, 0, 1) },
    ]);
    const fA = this._anchor(a, 0.02, -0.065, 0.0055);
    const fw = 0.1, fh = 0.075;
    this.G.strip(fA, fw, fh, (g, w, h) => {
      for (const [v, t] of [[0, '0'], [15, '15'], [30, '30'], [40, '40']]) { const y = -h / 2 + 0.014 + v / 40 * (h - 0.03); g.strokeStyle = '#d9dcd6'; g.lineWidth = 0.0006; g.beginPath(); g.moveTo(-0.004, y); g.lineTo(0.004, y); g.stroke(); D.rtext(g, t, 0.0, y + 0.0045, 0.0052); }
      D.rtext(g, 'ПРЕДКР', -0.03, -h / 2 + 0.006, 0.0055); D.rtext(g, 'ЗАКР', 0.03, -h / 2 + 0.006, 0.0055); D.rtext(g, 'МЕХАНИЗАЦИЯ', 0, h / 2 - 0.006, 0.0056);
    }, [
      { x: -0.03, y0: -fh / 2 + 0.014, y1: fh / 2 - 0.016, w: 0.012, get: () => ((this.fm.flap || 0) > 0.02 ? 17 / 40 : 0) },
      { x: 0.03, y0: -fh / 2 + 0.014, y1: fh / 2 - 0.016, w: 0.012, get: () => clamp(this.fm.flap || 0, 0, 1) },
    ]);
    L('СИ-57', -0.16, -0.02, 0.007);
    // stab trim position (needle) beside the flaps
    const stabF = D.lin(-1, 1, -100 * DEG, 100 * DEG);
    this._gauge(a, 0.12, -0.065, 0.034, { name: 'stab', needles: [{ get: () => stabF(clamp(this.fm.controls.trim || 0, -1, 1)), len: 0.86, w: 0.1 }],
      face: (gg) => { D.bg(gg); D.ticks(gg, stabF, -1, 1, 0.25, 0.8, 0.93, 0.03); D.text(gg, 'ПИК', -0.5, 0.35, 0.12); D.text(gg, 'КАБР', 0.5, 0.35, 0.12); D.text(gg, 'СТАБ', 0, 0.58, 0.13); D.arc(gg, stabF, -0.1, 0.4, 0.88, 0.06, GRN_); } });
    // green CRT (weather radar / nav / engines) lower centre + printed speed / weight card beside it [P1, P5]
    {
      const cA = this._anchor(a, -0.09, -0.215, 0.004);
      const bz = rbox(0.2, 0.15, 0.03, 0.01, this.M.bezel); bz.position.set(-0.09, -0.215, -0.0135); a.add(bz); this._crtFrame(a, -0.09, -0.215, 0.175, 0.13);
      this.crt = this._screen(cA, 0.165, 0.12, 320, 240, (gx, w, h) => this._drawCrt(gx, w, h));
      this._button(a, -0.165, -0.31, 'РЛС', 'Ekran: hava radarı (РЛС)', () => { this.crtPage = 0; }, { kind: 'green', w: 0.026, h: 0.014, lit: () => this.crtPage === 0 });
      this._button(a, -0.115, -0.31, 'НАВ', 'Ekran: navigasyon (НАВ)', () => { this.crtPage = 1; }, { kind: 'green', w: 0.026, h: 0.014, lit: () => this.crtPage === 1 });
      this._button(a, -0.065, -0.31, 'ДВ', 'Ekran: motor parametreleri (ДВ)', () => { this.crtPage = 2; }, { kind: 'green', w: 0.026, h: 0.014, lit: () => this.crtPage === 2 });
      this._button(a, -0.015, -0.31, 'ЯРК', 'Ekran parlaklığı (ЯРКОСТЬ)', () => { this.crtBright = ((this.crtBright ?? 2) + 1) % 3; }, { kind: 'white', w: 0.026, h: 0.014 });
      const card = this._card(0.13, 0.14, 'КАРТА СКОРОСТЕЙ', ['m, т', '400', '450', '500', '550', '600'], ['V1', '255', '265', '275', '285', '295'], ['Vr', '265', '275', '285', '295', '305'], ['V2', '290', '300', '310', '320', '330']);
      card.position.set(0.14, -0.235, 0.004); a.add(card);
    }
    this._denseCentre(a, L);
  }

  // printed card (speed / weight table) as a textured plane
  _card(w, h, title, ...cols) {
    const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * h / w);
    const g = c.getContext('2d');
    g.fillStyle = '#d9dccf'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#16304e'; g.font = `700 17px ${FONT}`; g.textAlign = 'center'; g.fillText(title, c.width / 2, 22);
    g.strokeStyle = '#3c4a56'; g.lineWidth = 1;
    cols.forEach((col, i) => col.forEach((t, j) => { const x = 14 + i * (c.width - 28) / cols.length, y = 40 + j * 36; g.strokeRect(x, y, (c.width - 28) / cols.length, 36); g.fillStyle = '#111'; g.font = `600 ${j ? 16 : 15}px ${FONT}`; g.fillText(t, x + (c.width - 28) / cols.length / 2, y + 24); }));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }); m.envMapIntensity = 0.3;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  }

  // canvas screen (CRT): returns { mesh, draw }
  _screen(anchor, w, h, pw, ph, draw) {
    const c = document.createElement('canvas'); c.width = pw; c.height = ph;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const m = new THREE.MeshBasicMaterial({ map: t, toneMapped: true });
    m.color.setScalar(0.85);
    const me = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); me.position.z = 0.002;
    anchor.add(me);
    const gm = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.1, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    gm.envMapIntensity = 0.45; gm.userData.noWorld = true;
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), gm);
    gl.position.z = 0.0045; gl.renderOrder = 3; anchor.add(gl);
    this.dyn.add(me); this.dyn.add(gl);
    const s = { mesh: me, mat: m, c, g: c.getContext('2d'), t, draw, glass: gl };
    (this.screens ||= []).push(s);
    return s;
  }

  // monochrome green CRT (P1): weather radar sweep / nav / engine bars
  _drawCrt(g, w, h) {
    const r = this._r || {}, pw = !!r.avionicsPowered;
    g.fillStyle = '#020a04'; g.fillRect(0, 0, w, h);
    if (!pw) return;
    // lit phosphor: the whole face glows green (photo an225_01), brighter toward the centre
    const ph = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7);
    ph.addColorStop(0, '#1d6a2c'); ph.addColorStop(1, '#0b3415');
    g.fillStyle = ph; g.fillRect(0, 0, w, h);
    const k = [0.55, 0.8, 1][this.crtBright ?? 2];
    const G = (a) => `rgba(${Math.round(170 * k)},${Math.round(255 * k)},${Math.round(170 * k)},${Math.min(1, a * 1.3)})`;
    const T = (t, x, y, al = 'left', s = 15, a = 1) => { g.font = `600 ${s}px ${FONT}`; g.fillStyle = G(a); g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x, y); };
    if (this.crtPage === 0) this._drawRadar(g, w, h, G, T);
    else if (this.crtPage === 1) {
      T('НАВИГАЦИЯ', w / 2, 14, 'center');
      const cx = w / 2, cy = 135, hdg = (r.heading || 0) * DEG;
      g.strokeStyle = G(0.4); g.lineWidth = 1.5; for (const rr of [45, 90]) { g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.stroke(); }
      g.save(); g.translate(cx, cy); g.rotate(hdg); g.strokeStyle = G(1); g.lineWidth = 2; g.beginPath(); g.moveTo(0, -14); g.lineTo(0, 10); g.moveTo(-10, -2); g.lineTo(10, -2); g.moveTo(-5, 8); g.lineTo(5, 8); g.stroke();
      g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, -14); g.lineTo(0, -100); g.stroke(); g.setLineDash([]); g.restore();
      T('С', cx, cy - 98, 'center', 13);
      const n1 = r.nav1 || {};
      T(`НАВ1 ${(this.sys.state.nav1?.active || 0).toFixed(2)} ${n1.ident || ''}  ${n1.dme?.ok ? (n1.dme.d / 1000).toFixed(1) + ' км' : ''}`, 6, 226, 'left', 12);
      T(`ПУТЬ ${wrap360(r.track || 0)}°  W ${Math.round((r.gs || 0) * KMH)} км/ч`, w / 2, 34, 'center', 13);
    } else {
      T('ДВИГАТЕЛИ  n ВЕНТ %', w / 2, 14, 'center');
      for (let q = 0; q < 6; q++) {
        const x = 30 + q * 52, sd = q < 3 ? 0 : 1, n1 = (+r.n1?.[sd] || 0) * this.eng6[q].spool;
        g.strokeStyle = G(0.5); g.lineWidth = 2; g.strokeRect(x - 10, 40, 20, 140);
        const hg = clamp(n1 / 110, 0, 1) * 136; g.fillStyle = G(0.85); g.fillRect(x - 8, 178 - hg, 16, hg);
        T(String(q + 1), x, 194, 'center', 14); T(n1.toFixed(0), x, 30, 'center', 13);
      }
      T(`Σ ${(((+r.fuelFlowPph?.[0] || 0) + (+r.fuelFlowPph?.[1] || 0)) * 0.4536 / 1000).toFixed(1)} т/ч   ОСТАТОК ${((r.fuelTotalLbs || 0) * 0.4536 / 1000).toFixed(0)} т`, w / 2, 222, 'center', 13);
    }
  }

  _drawRadar(g, w, h, G, T) {
    const r = this._r || {};
    const cx = w / 2, cy = h - 10, t = performance.now() / 1000, a = Math.sin(t * 0.9) * 0.95;
    g.strokeStyle = G(0.4); g.lineWidth = 2;
    for (const rr of [70, 140, 210]) { g.beginPath(); g.arc(cx, cy, rr, -Math.PI / 2 - 1, -Math.PI / 2 + 1); g.stroke(); }
    for (const an of [-1, -0.5, 0, 0.5, 1]) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(an) * 220, cy - Math.cos(an) * 220); g.stroke(); }
    g.strokeStyle = G(0.95); g.lineWidth = 4; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(a) * 230, cy - Math.cos(a) * 230); g.stroke();
    const agl = (r.agl ?? 9999) * M_FT;
    g.fillStyle = G(0.6);
    for (let i = 0; i < 60; i++) { const an = -1 + ((i * 37) % 80) / 40, rr = agl < 3000 ? 40 + ((i * 53) % 170) : 160 + ((i * 29) % 50); if (Math.abs(an - a) < 0.9) g.fillRect(cx + Math.sin(an) * rr - 3, cy - Math.cos(an) * rr - 2, 7, 5); }
    T('РЛС  ГРОЗА  50 км', 6, 14, 'left', 13); T(`К ${wrap360(r.heading || 0)}°`, w - 6, 14, 'right', 13);
  }

  // ------------------------------------------------------------------------------------------------- glareshield (SAU-3-400)
  _glareshield() {
    const P = PIT.panel, M = this.M;
    const top = P.y + Math.cos(P.tilt) * P.h / 2, zt = P.z - Math.sin(P.tilt) * P.h / 2;
    // thin crinkle-black coaming (photo an225_03: a slim lip over the panels, not a slab), tapered toward the corners
    const deck = rbox(2.5, 0.024, 0.28, 0.01, M.glare); deck.position.set(0, top + 0.045, zt - 0.1); this.group.add(deck);
    const lip = rbox(2.56, 0.05, 0.045, 0.016, M.glare); lip.position.set(0, top + 0.03, zt + 0.045); this.group.add(lip);
    const edge = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.56, 10), M.rubber); edge.rotation.z = Math.PI / 2; edge.position.set(0, top + 0.055, zt + 0.07); this.group.add(edge);
    // central raised box holding the AFCS control panels (P1): black, angled toward the crew
    const box = rbox(0.98, 0.1, 0.17, 0.014, M.glare); box.position.set(0.02, top + 0.06, zt - 0.005); this.group.add(box);
    const fr = this._frame([0.02, top + 0.06, zt + 0.081], -0.18);
    const A = this._anchor(fr, 0, 0);
    const ap = () => this.sys.ap, press = (b) => { try { this.sys.press(b); } catch { /* */ } };
    const leg = [];
    const T = (t, x, y, s = 0.0068, c) => leg.push({ t, x, y, s, c });
    const W = (x, y, get, w = 0.07, col = '#ffb84a', h = 0.02) => this.G.windows.push({ gauge: { anchor: A, r: 1 }, x, y, w, h, get, color: col, size: 0.8, last: null });
    // 1. PZS-1M speed selector: "Vпр" window + knob [S6]
    T('Vпр', -0.44, 0.04); T('ПЗС', -0.44, -0.042, 0.006);
    W(-0.44, 0.015, () => String(Math.round(this.absu.spd)), 0.06);
    this._knob(A, -0.44, -0.02, 'ПЗС — Hedef hız (Vпр, km/h, A/T + УСИМ okuna) — tekerlek ±5, Shift ±50', (d) => { this.absu.spd = clamp(this.absu.spd + d * 5, 220, 900); }, { guide: 'Speed knob', r: 0.011 });
    // 2. PVM-1M vertical manoeuvre: Vy dial + Н ЭШЕЛОНА metres counter, Vy / Нэ push lights, ДЕНЬ-НОЧЬ [S6, P1]
    const vyA = this._anchor(A, -0.355, 0.008, 0.002);
    const vyF = D.lin(-15, 15, -150 * DEG, -30 * DEG);
    this.G.add(vyA, 0.022, { name: 'Vy', needles: [{ get: () => vyF(this.absu.vs), len: 0.85, w: 0.1, color: ORG_ }],
      face: (gg) => { D.bg(gg); D.ticks(gg, vyF, -15, 15, 5, 0.8, 0.95, 0.06); D.text(gg, 'Vy', 0.25, 0.4, 0.3); } });
    T('ВЕРТ СКОР', -0.355, -0.03, 0.006);
    this._knob(A, -0.31, -0.02, 'ПВМ — Dikey hız (Vy, ±0,5 m/s ≈ 100 fpm)', (d) => { if (!this.vsMode) this._vsMode(); this.absu.vs = clamp(Math.round((this.absu.vs + d * 0.5) * 2) / 2, -7.5, 7.5); this.sys.set('ap.vsTarget', this.absu.vs / 0.00508); }, { guide: 'V/S wheel', r: 0.01 });
    T('Н ЭШЕЛОНА', -0.24, 0.042); T('МЕТРЫ', -0.24, -0.006, 0.0055);
    W(-0.24, 0.022, () => String(this.absu.altM).padStart(5, '0'), 0.075);
    this._knob(A, -0.18, 0.012, () => `ПВМ — Н ЭШЕЛОНА: ${this.absu.altM} m (= ${Math.round(this.absu.altM / M_FT / 100) * 100} ft), tekerlek ±50 m, Shift ±500`, (d) => { this.absu.altM = clamp(this.absu.altM + d * 50, 0, 12500); this.sys.set('ap.altTarget', this.absu.altM / M_FT); }, { guide: 'ALT knob', r: 0.011 });
    this._button(A, -0.27, -0.03, 'Vy', 'Vy — dikey hız modu (V/S)', () => this._vsMode(), { guide: 'V/S', kind: 'green', w: 0.026, h: 0.017, lit: () => ap().on && this.vsMode });
    this._button(A, -0.225, -0.03, 'Нэ', 'Нэ — seçili irtifayı yakala (ALT ARM: Н ЭШЕЛОНА)', () => { if (ap().on) { ap().armAlt = true; this.sys.set('ap.altTarget', this.absu.altM / M_FT); } }, { kind: 'green', w: 0.026, h: 0.017, lit: () => ap().on && !!ap().armAlt });
    this._switch(A, -0.18, -0.03, 'ДЕНЬ – НОЧЬ — Uyarı lambası parlaklığı', () => !!this.dimLamps, (v) => { this.dimLamps = v; }, { names: ['ДЕНЬ', 'НОЧЬ'] });
    // 3. SAU-3-400 mode panel: push lights + course-mode selector
    const B = (x, y, txt, label, fn, lit, guide, kind = 'green') => this._button(A, x, y, txt, label, fn, { lit, guide, kind, w: 0.03, h: 0.018 });
    T('САУ-3-400', -0.07, 0.046, 0.0065);
    B(-0.125, 0.022, 'АП', 'АП — Otopilot devreye al / ayır', () => { if (ap().on) press('ap.DISC'); else press('ap.AP'); }, () => ap().on, 'AP');
    B(-0.125, -0.002, 'АТ', 'АТ — Otomatik gaz (autothrottle), ПЗС hızını tutar', () => this._atToggle(), () => this.at.on, 'A/T');
    B(-0.085, 0.022, 'ГОРИЗ', 'ГОРИЗ — Yatay uçuşa getir (kanat düz + V/S 0)', () => { if (!ap().on) press('ap.AP'); if (ap().lateral === 'HDG') press('ap.HDG'); this.absu.vs = 0; this._vsMode(); this.absu.vs = 0; this.sys.set('ap.vsTarget', 0); }, () => ap().on && ap().lateral === 'ROL' && this.vsMode && !this.absu.vs);
    B(-0.085, -0.002, 'ЗК', 'ЗК — Seçili rota (HDG)', () => { if (!ap().on) press('ap.AP'); if (ap().lateral !== 'HDG') press('ap.HDG'); }, () => ap().on && ap().lateral === 'HDG', 'HDG');
    B(-0.045, 0.022, 'ВЕРТ', 'ВЕРТ — Dikey hız tutma (V/S, ПВМ Vy)', () => this._vsMode(), () => ap().on && this.vsMode);
    B(-0.045, -0.002, 'ВЫС', 'ВЫС — İrtifa tutma (ALT HOLD)', () => { if (!ap().on) return; this.vsMode = false; if (ap().vertical !== 'ALT') press('ap.ALT'); }, () => ap().on && ap().vertical === 'ALT', 'ALT', 'blue');
    B(-0.005, 0.022, 'СКОР', 'СКОР — A/T hız modu (Vпр)', () => { this.at.mode = 'SPD'; if (!this.at.on) this._atToggle(); }, () => this.at.on && this.at.mode !== 'MACH', undefined, 'white');
    B(-0.005, -0.002, 'МАХ', 'МАХ — A/T Mach tutma (mevcut M)', () => { this.at.mode = 'MACH'; this.at.mach = this._r?.mach || 0.7; if (!this.at.on) this._atToggle(); }, () => this.at.on && this.at.mode === 'MACH', undefined, 'amber');
    const modes = ['КУРС I', 'КУРС II', 'НАВИГ', 'ЗАХОД'];
    this._knob(A, 0.045, 0.008, () => `САУ rota modu seçici: ${modes[this.sauSel || 0]} (НАВИГ = VOR/LOC, ЗАХОД = ILS yaklaşma)`, (d) => this._sauSel(clamp((this.sauSel || 0) + Math.sign(d), 0, 3)),
      { guide: 'APP', r: 0.013, big: true, get: () => -0.9 + (this.sauSel || 0) * 0.6 });
    T('КУРС I', 0.03, 0.04, 0.0048); T('КУРС II', 0.062, 0.04, 0.0048); T('НАВИГ', 0.07, -0.004, 0.0048); T('ЗАХОД', 0.05, -0.03, 0.0048);
    this._button(A, 0.1, -0.03, 'ОТКЛ', 'ОТКЛ АП — Otopilotu ayır', () => press('ap.DISC'), { kind: 'red', w: 0.028, h: 0.016 });
    // 4. light-blue retrofit module: three green 7-segment displays (INS / FMS readout) [P1]
    const mod = rbox(0.24, 0.085, 0.012, 0.004, new THREE.MeshStandardMaterial({ color: 0x9cbcc4, roughness: 0.6 })); mod.position.set(0.3, 0, 0.002); A.add(mod);
    const seg = (x, get) => this.G.windows.push({ gauge: { anchor: A, r: 1 }, x, y: 0.015, w: 0.065, h: 0.026, get, color: '#7dff8a', bg: '#06140a', size: 0.85, font: '"Consolas", monospace', last: null });
    seg(0.23, () => String(wrap360(this._r?.track || 0)).padStart(3, '0') + '°');
    seg(0.3, () => String(Math.round((this._r?.gs || 0) * KMH)).padStart(4, ' '));
    seg(0.37, () => { const d = this._destKm(); return d == null ? '----' : String(Math.round(d)).padStart(4, ' '); });
    for (let i = 0; i < 5; i++) this.lamps.add(A, 0.23 + i * 0.035, -0.022, 0.026, 0.016, ['ПУТЬ', 'W', 'S', 'ППМ', 'ВВОД'][i], 'white', () => false, { button: true, z: 0.009 });
    T('ПУТЬ°', 0.23, 0.036, 0.0052); T('W км/ч', 0.3, 0.036, 0.0052); T('S км', 0.37, 0.036, 0.0052);
    const p = panel(0.98, 0.1, { color: '#1a1c1d', legends: leg, depth: 0.012, px: 2200, screws: true }); p.position.z = -0.001; A.add(p);
    // cockpit fans on the centre post + standby compass (P1, P5)
    for (const sx of [-1, 1]) {
      const f = new THREE.Group(); f.position.set(sx * 0.13, top + 0.29, zt - 0.3); f.rotation.set(0.3, sx * 0.4, 0); this.group.add(f);
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.09, 14), M.black); motor.rotation.x = Math.PI / 2; f.add(motor);
      // wire guard (rings + spokes) over four blades, mount bracket (photo an225_03: two black fans under the header)
      for (const [rr, zz] of [[0.075, 0.075], [0.05, 0.08], [0.075, 0.035]]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.0025, 4, 28), M.black); ring.position.z = zz; f.add(ring); }
      for (let k = 0; k < 6; k++) { const sp = rbox(0.003, 0.15, 0.003, 0.001, M.black); sp.rotation.z = k * Math.PI / 6; sp.position.z = 0.08; f.add(sp); }
      for (let k = 0; k < 4; k++) { const bl = rbox(0.03, 0.062, 0.003, 0.012, M.dark); bl.position.set(Math.sin(k * Math.PI / 2) * 0.034, Math.cos(k * Math.PI / 2) * 0.034, 0.058); bl.rotation.set(0.35, 0, -k * Math.PI / 2); f.add(bl); }
      const br = rbox(0.02, 0.1, 0.02, 0.005, M.black); br.position.set(0, 0.06, -0.02); f.add(br);
    }
    const comp = rbox(0.07, 0.06, 0.06, 0.012, M.black); comp.position.set(0, top + 0.2, zt - 0.32); this.group.add(comp);
    this._denseGlare(top, zt);
  }

  // solid windscreen posts in the deck's blue-grey (the skin's forehead is opened below the header from inside)
  _windowPosts() {
    const m = new THREE.MeshStandardMaterial({ color: 0x5b7b80, roughness: 0.7 }); m.envMapIntensity = 0.35;
    const post = (a, b, w = 0.075, d = 0.06) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
      const me = rbox(w, len, d, 0.012, m); me.position.copy(A).add(B).multiplyScalar(0.5);
      me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); this.group.add(me);
    };
    post([0, 2.86, -29.47], [0, 2.0, -30.8], 0.07);
    for (const s of [-1, 1]) {
      post([s * 1.2, 2.66, -28.66], [s * 1.2, 2.0, -29.5], 0.08);
      post([s * 1.3, 2.9, -28.3], [s * 1.2, 2.66, -28.66], 0.08); // up into the header
      // windscreen header beam (V in plan, centre post -> corner post): the clean top edge of the glazing cut-out
      post([0, 2.86, -29.47], [s * 1.2, 2.66, -28.66], 0.11, 0.07);
    }
  }

  _sauSel(i) {
    const ap = this.sys.ap, prev = this.sauSel || 0;
    this.sauSel = i;
    const press = (b) => { try { this.sys.press(b); } catch { /* */ } };
    const active = (b) => ap.lateral === b || ap.armLat === b;
    if (i === 2 && !active('NAV')) press('ap.NAV');
    else if (i === 3 && !active('APR')) press('ap.APR');
    else if (i < 2 && prev >= 2) { if (active('NAV')) press('ap.NAV'); if (active('APR')) press('ap.APR'); }
  }

  _destKm() {
    const d = this.dest;
    if (!d) return null;
    return Math.hypot(d.x - this.fm.pos[0], d.z - this.fm.pos[2]) / 1000;
  }

  // ------------------------------------------------------------------------------------------------- pedestal
  _pedestal() {
    const M = this.M, P = PIT.pedestal, F = PIT.floor, g = this.group, S = () => this.sys.state, c = this.fm.controls;
    const len = P.z1 - P.z0;
    const body = rbox(P.w, P.top - F, len, 0.02, M.console); body.position.set(0, (P.top + F) / 2 - 0.01, (P.z0 + P.z1) / 2); g.add(body);
    // forward riser up to the centre panel (thrust-lever quadrant), the levers stand up in front of the panel (P1, P5)
    const fwd = this._frame([0, P.top + 0.012, P.z0 + 0.2], 0);
    const leg = [];
    const T = (t, x, y, s = 0.0085) => leg.push({ t, x, y, s });
    const thr = () => S().engine?.throttle ?? c.throttle ?? 0;
    const setThr = (v) => { this.at.on = false; this.sys.set('engine.throttle', clamp(v, 0, 1)); };
    const rev = () => +(S().engine?.reverse || 0);
    this.thrLevers = [];
    for (let k = 0; k < 6; k++) {
      const x = -0.1 + k * 0.04, outer = k === 0 || k === 5;
      const piv = this._pivot(fwd, [x, 0.0, 0.004]);
      const L = outer ? 0.26 : 0.29; const arm = rbox(0.008, L, 0.008, 0.002, M.metal); arm.position.set(0, L / 2, 0); piv.add(arm);
      // yellow cylindrical knob (1 and 6 wider and lower, coupled to 2 / 5 for take-off and landing [S7])
      const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, outer ? 0.04 : 0.03, 14), M.knobYel); kn.rotation.z = Math.PI / 2; kn.position.set(0, L, 0); piv.add(kn);
      this.thrLevers.push({ piv });
      const hit = { label: () => `РУД ${k + 1} — Gaz kolu (6 kol birlikte; 1↔2, 6↔5 bağlı): ${Math.round(20 + thr() * 100)}° · %${Math.round(thr() * 100)}`, guide: 'Thrust levers', cursor: 'ns-resize',
        drag: (dy) => setThr(thr() - dy * 0.006), wheel: (d) => setThr(thr() + d * 0.05) };
      this._hit(piv, 0, L, [0.036, 0.05, 0.04], hit, 0);
    }
    // reverse levers for engines 2-5 only (1 and 6 stay at idle [S7]): small yellow-capped levers in front of the quadrant
    this.revLevers = [];
    for (let k = 1; k <= 4; k++) {
      const x = -0.1 + k * 0.04;
      const rp = this._pivot(fwd, [x, 0.004, 0.075]);
      const rl = rbox(0.006, 0.05, 0.006, 0.002, M.steel); rl.position.set(0, 0.025, 0); rp.add(rl);
      const cp = rbox(0.016, 0.012, 0.012, 0.004, M.knobYel); cp.position.set(0, 0.05, 0); rp.add(cp);
      this.revLevers.push(rp);
      this._hit(rp, 0, 0.04, [0.026, 0.04, 0.03], { label: () => `РЕВЕРС ${k + 1} — Ters itki (motor 2-5): ${rev() > 0.02 ? `%${Math.round(rev() * 100)}` : 'KAPALI'} (yerde, gaz rölantide; sürükle)`, guide: 'Reverse', cursor: 'ns-resize',
        click: () => { if (rev() > 0.02) this.sys.set('engine.reverse', 0); else if (this.fm.onGround) { setThr(0); this.sys.set('engine.reverse', 0.3); } else this.msg = 'Ters itki yalnız yerde'; this._click(); },
        drag: (dy) => { if (this.fm.onGround && thr() < 0.1) this.sys.set('engine.reverse', clamp(rev() - dy * 0.006, 0, 1)); } }, 0);
    }
    for (let k = 0; k < 6; k++) { const sl = rbox(0.012, 0.004, 0.13, 0.002, M.black); sl.position.set(-0.1 + k * 0.04, 0.004, 0.0); fwd.add(sl); }
    T('РУД', 0, 0.1, 0.011); T('РЕВЕРС', 0, -0.11, 0.0075); T('ВЗЛЁТ', 0, 0.075, 0.0075); T('МГ', 0, -0.03, 0.0075);
    for (let k = 0; k < 6; k++) T(String(k + 1), -0.1 + k * 0.04, 0.05, 0.0095);
    // spoiler T-handle (grey, left) and flap lever (white ball, right), parking brake yellow T-grip (right, aft) [P5, inferred]
    const sbGet = () => c.speedbrake || 0;
    {
      const piv = this._pivot(fwd, [-0.19, 0.004, -0.02]);
      const arm = rbox(0.008, 0.13, 0.008, 0.002, M.metal); arm.position.set(0, 0.065, 0); piv.add(arm);
      const th = rbox(0.06, 0.016, 0.016, 0.005, M.yoke); th.position.set(0, 0.13, 0); piv.add(th);
      this._hit(piv, 0, 0.13, [0.07, 0.04, 0.04], { label: () => `ИНТЕРЦЕПТОРЫ — Spoiler kolu: ${sbGet() >= 0.99 ? 'TAM' : sbGet() > 0.01 ? `%${Math.round(sbGet() * 100)}` : 'KAPALI'}`, guide: 'Speedbrake', cursor: 'ns-resize',
        drag: (dy) => { c.speedbrake = clamp(sbGet() + dy * 0.008, 0, 1); }, wheel: (d) => { c.speedbrake = clamp(sbGet() - d * 0.25, 0, 1); },
        click: () => { c.speedbrake = sbGet() > 0.05 ? 0 : 1; this._click(); } }, 0);
      this.anims.push(() => { piv.rotation.x = -0.3 + sbGet() * 0.7; });
      T('ИНТЕРЦ.', -0.19, 0.1, 0.008); T('ВЫП', -0.19, -0.05, 0.007);
    }
    const notches = this.fm.spec.flapNotches, names = this.fm.spec.flapNames || [];
    const fIdx = () => notches.reduce((b, n, i) => (Math.abs(n - c.flaps) < Math.abs(notches[b] - c.flaps) ? i : b), 0);
    {
      const piv = this._pivot(fwd, [0.19, 0.004, -0.02]);
      const arm = rbox(0.008, 0.13, 0.008, 0.002, M.metal); arm.position.set(0, 0.065, 0); piv.add(arm);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.017, 16, 10), M.ivory); ball.position.set(0, 0.135, 0); piv.add(ball);
      this._hit(piv, 0, 0.135, [0.045, 0.05, 0.05], { label: () => `ЗАКРЫЛКИ — Flap kolu: ${names[fIdx()] ?? ''}° (tıkla: üst yarı geri / alt yarı ileri; tekerlek)`, guide: 'Flaps', cursor: 'ns-resize',
        wheel: (d) => { c.flaps = notches[clamp(fIdx() - d, 0, notches.length - 1)]; },
        click: (p) => { c.flaps = notches[clamp(fIdx() + (p?.z < 0 ? 1 : -1), 0, notches.length - 1)]; this._click(); } }, 0);
      this.anims.push(() => { piv.rotation.x = 0.35 - fIdx() / (notches.length - 1) * 0.7; });
      names.forEach((n, i) => T(n, 0.222, 0.06 - i * 0.03, 0.0075));
      T('ЗАКР.', 0.19, 0.1, 0.008);
    }
    const qd = this._frame([0, 0.002, 0], -Math.PI / 2, 0, 0, fwd); const p1 = panel(P.w - 0.02, 0.36, { color: COL.console, legends: leg, depth: 0.012, px: 1800, paint: this._paint(qd, P.w - 0.02, 0.36, leg, { density: 0.7 }) }); p1.position.set(0, 0.0, 0); qd.add(p1);
    // aft deck: stab trim knob (red collar), parking brake T-grip, radio control boxes, padded armrest at the rear
    const aft = this._frame([0, P.top + 0.003, -28.05], -Math.PI / 2 + 0.03);
    const leg2 = [];
    const T2 = (t, x, y, s = 0.0085) => leg2.push({ t, x, y, s });
    {
      const tk = this._pivot(aft, [-0.12, 0.17, 0.004]);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.012, 24), M.red); collar.rotation.x = Math.PI / 2; collar.position.z = 0.006; tk.add(collar);
      const kb = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.03, 24), M.black); kb.rotation.x = Math.PI / 2; kb.position.z = 0.025; tk.add(kb);
      const ptr = rbox(0.004, 0.022, 0.004, 0.001, M.ivory); ptr.position.set(0, 0.012, 0.041); tk.add(ptr);
      this._hit(tk, 0, 0, [0.08, 0.08, 0.06], { label: () => `ТРИМ СТАБ — Yunus trimi ${(c.trim || 0).toFixed(2)} (tekerlek; tıkla üst yarı = burun yukarı)`, guide: 'Elevator trim', cursor: 'ew-resize',
        click: (p) => { c.trim = clamp((c.trim || 0) + (p?.y > 0 ? 0.02 : -0.02), -1, 1); this._click(); },
        wheel: (d) => { c.trim = clamp((c.trim || 0) + d * 0.01, -1, 1); }, drag: (dy) => { if (dy) c.trim = clamp((c.trim || 0) - Math.sign(dy) * 0.01, -1, 1); } }, 0.03);
      this.anims.push(() => { tk.rotation.z = -(c.trim || 0) * 2.5; });
      T2('ТРИМ СТАБ', -0.12, 0.225, 0.008); T2('КАБР', -0.07, 0.2, 0.007); T2('ПИК', -0.07, 0.14, 0.007);
    }
    {
      const piv = this._pivot(aft, [0.13, 0.17, 0.004]);
      const st = rbox(0.008, 0.008, 0.04, 0.002, M.steel); st.position.set(0, 0, 0.02); piv.add(st);
      const hd = rbox(0.055, 0.016, 0.016, 0.006, M.knobYel); hd.position.set(0, 0, 0.042); piv.add(hd);
      this._hit(piv, 0, 0, [0.07, 0.04, 0.05], { label: () => `СТОЯНОЧНЫЙ ТОРМОЗ — Park freni: ${c.parkingBrake ? 'ÇEKİLİ' : 'BIRAKILDI'}`, guide: 'Parking brake', click: () => { c.parkingBrake = !c.parkingBrake; this._click(); } }, 0.04);
      this.anims.push(() => { piv.position.z = c.parkingBrake ? 0.03 : 0.004; });
      T2('СТОЯН. ТОРМОЗ', 0.13, 0.225, 0.0075);
    }
    // radios: NAV 1 / NAV 2 (КУРС-МП), VHF COM, transponder
    const rad = (y, title, path, step, fmt, guide) => {
      const a = this._anchor(aft, 0, y);
      T2(title, -0.17, y + 0.024, 0.0075);
      this.G.windows.push({ gauge: { anchor: a, r: 1 }, x: -0.06, y: 0, w: 0.085, h: 0.022, get: () => fmt('active'), color: '#ffb84a', last: null });
      this.G.windows.push({ gauge: { anchor: a, r: 1 }, x: 0.06, y: 0, w: 0.085, h: 0.022, get: () => fmt('standby'), color: '#ffb84a', last: null });
      this._knob(a, 0.155, 0, `${title}: yedek frekans (tekerlek: kHz, Shift: MHz)`, (d) => { try { this.sys.adjust(`${path}.standby`, Math.abs(d) >= 10 ? Math.sign(d) : Math.sign(d) * step); } catch { /* */ } }, { guide, r: 0.011 });
      this._button(a, 0.0, 0, '⇄', `${title}: aktif ↔ yedek`, () => { try { this.sys.press(`${path}.swap`); } catch { /* */ } }, { kind: 'white', w: 0.02, h: 0.014 });
    };
    rad(0.06, 'НАВ 1  КУРС-МП', 'nav1', 0.05, (k) => (this.sys.state.nav1?.[k] ?? 0).toFixed(2), 'NAV1');
    rad(-0.02, 'НАВ 2', 'nav2', 0.05, (k) => (this.sys.state.nav2?.[k] ?? 0).toFixed(2), 'NAV2');
    rad(-0.1, 'УКВ  СВЯЗЬ', 'com1', 0.025, (k) => (this.sys.state.com1?.[k] ?? 0).toFixed(3), 'COM1');
    this._densePedestal(fwd, aft, leg2);
    const p2 = panel(P.w - 0.02, 0.5, { color: COL.console, legends: leg2, depth: 0.012, px: 1800, paint: this._paint(aft, P.w - 0.02, 0.5, leg2, { oy: 0.03, density: 0.8 }) }); p2.position.set(0, 0.03, -0.002); aft.add(p2);
    const arm = rbox(P.w + 0.04, 0.09, 0.32, 0.04, M.leather); arm.position.set(0, P.top + 0.04, P.z1 - 0.14); g.add(arm);
    // aft end of the pedestal (photo an225_03): black padded box over a turquoise foot step on the carpet
    const blk = rbox(P.w + 0.03, 0.2, 0.06, 0.02, M.leather); blk.position.set(0, P.top - 0.12, P.z1 + 0.01); g.add(blk);
    const step = rbox(P.w - 0.04, 0.16, 0.2, 0.012, M.console); step.position.set(0, F + 0.08, P.z1 + 0.1); g.add(step);
  }

  // ------------------------------------------------------------------------------------------------- overhead (modest: lights, air data, radios)
  _overhead() {
    const S = () => this.sys.state, set = (p, v) => { try { this.sys.set(p, v); } catch { /* */ } };
    const fr = this._frame([0, 3.12, -28.55], Math.PI / 3);
    const A = this._anchor(fr, 0, 0);
    const hous = rbox(1.56, 0.52, 0.18, 0.03, this.M.panelDark); hous.position.set(0, 0.0, -0.11); A.add(hous);
    const lip = rbox(1.5, 0.05, 0.06, 0.015, this.M.panelDark); lip.position.set(0, -0.255, -0.0); A.add(lip);
    const leg = [];
    const T = (t, x, y, s = 0.0075) => leg.push({ t, x, y, s });
    const sw = (x, y, label, get, setV, opts = {}) => { T(opts.cap ?? '', x, y + 0.026, 0.0062); return this._switch(A, x, y, label, get, setV, opts); };
    const Lt = (k) => [() => !!S().lights?.[k], (v) => set('lights.' + k, v)];
    // centre box: exterior / interior lights, transponder
    T('ОСВЕЩЕНИЕ', 0, 0.2, 0.0085);
    sw(-0.15, 0.15, 'ФАРЫ — İniş farları (LANDING)', ...Lt('landing'), { guide: 'Landing lights', cap: 'ФАРЫ' });
    sw(-0.1, 0.15, 'РУЛЁЖНЫЕ ФАРЫ — Taksi farı (TAXI)', ...Lt('taxi'), { guide: 'Taxi light', cap: 'РУЛЁЖ' });
    sw(-0.05, 0.15, 'АНО — Seyir ışıkları (NAV)', ...Lt('nav'), { guide: 'Nav lights', cap: 'АНО' });
    sw(0.0, 0.15, 'МАЯК — Beacon (çarpışma önleme)', ...Lt('beacon'), { guide: 'Beacon', cap: 'МАЯК' });
    sw(0.05, 0.15, 'ИМПУЛЬСНЫЕ ОГНИ — Strobe', ...Lt('strobe'), { guide: 'Strobe', cap: 'ИМП.' });
    sw(0.1, 0.15, 'ЛОГОТИП — Kuyruk aydınlatması', () => !!this.logoLt, (v) => { this.logoLt = v; }, { cap: 'ЛОГО' });
    sw(0.15, 0.15, 'ПЛАФОН — Kabin tavan ışığı', () => !!this.domeLt, (v) => { this.domeLt = v; }, { cap: 'ПЛАФОН' });
    sw(-0.15, 0.06, 'ПОДСВЕТ ПРИБОРОВ — Gösterge ışıkları', () => !!this.panelLt, (v) => { this.panelLt = v; }, { guide: 'Panel lights', cap: 'ПОДСВЕТ' });
    sw(-0.1, 0.06, 'ЗАЛИВАЮЩИЙ СВЕТ — Panel flood', () => !!this.floodLt, (v) => { this.floodLt = v; }, { cap: 'ЗАЛИВ.' });
    this._knob(A, -0.04, 0.06, () => `ПОДСВЕТ — panel ışığı parlaklığı %${Math.round((this.panelDim ?? 1) * 100)}`, (d) => { this.panelDim = clamp((this.panelDim ?? 1) + d * 0.1, 0.2, 1.5); }, { r: 0.01, get: () => (this.panelDim ?? 1) * 2 - 1 });
    // transponder (СО-2010-type control in the centre box)
    T('ОТВЕТЧИК', 0.1, 0.09, 0.0075);
    this.G.windows.push({ gauge: { anchor: A, r: 1 }, x: 0.07, y: 0.06, w: 0.07, h: 0.022, get: () => S().xpdr?.code ?? '', color: '#ffb84a', last: null });
    this._knob(A, 0.125, 0.06, () => `Transponder kodu ${S().xpdr?.code} (tekerlek: son hane, Shift: ilk hane)`, (d) => { try { this.sys.adjust('xpdr.code', Math.abs(d) >= 10 ? Math.sign(d) * 1000 : Math.sign(d)); } catch { /* */ } }, { r: 0.009 });
    const xm = ['OFF', 'SBY', 'ON', 'ALT'];
    this._knob(A, 0.165, 0.06, () => `ОТВЕТЧИК РЕЖИМ — Transponder modu: ${S().xpdr?.mode}`, (d) => { const i = xm.indexOf(S().xpdr?.mode); set('xpdr.mode', xm[clamp(i + Math.sign(d), 0, 3)]); },
      { guide: 'Transponder mode', r: 0.01, get: () => xm.indexOf(S().xpdr?.mode) * 0.6 - 0.9 });
    // air data / anti-ice row
    T('ИК ВСП · ОБОГРЕВ', 0, -0.02, 0.0085);
    sw(-0.15, -0.07, 'ОБОГРЕВ ПВД — Pitot ısıtma', () => !!S().pitotHeat, (v) => set('pitotHeat', v), { guide: 'Pitot heat', cap: 'ОБОГР.ПВД' });
    sw(-0.1, -0.07, 'ОБОГРЕВ СТЁКОЛ — Cam ısıtma', () => this.antiIce.window, (v) => { this.antiIce.window = v; }, { guide: 'Window heat', cap: 'СТЁКЛА' });
    sw(-0.05, -0.07, 'СВС №1-3 — Hava verisi bilgisayarları', () => this.adc !== false, (v) => { this.adc = v; }, { cap: 'СВС' });
    sw(0.0, -0.07, 'СРППЗ — Yere yaklaşma uyarısı (TAWS)', () => this.taws !== false, (v) => { this.taws = v; }, { cap: 'СРППЗ' });
    this.lamps.add(A, 0.07, -0.07, 0.055, 0.024, 'ОБЛЕДЕН.', 'amber', () => (this._r?.pitotIce || 0) > 0.2);
    this.lamps.add(A, 0.135, -0.07, 0.055, 0.024, 'ОБОГРЕВ\nПВД', 'green', () => !!S().pitotHeat);
    this.lamps.add(A, 0.07, -0.1, 0.055, 0.02, 'ССОС', 'amber', () => this.taws === false);
    this._denseOverhead(A, leg);
    const p = panel(0.42, 0.46, { color: COL.panel, legends: leg, depth: 0.03, px: 1800, paint: this._paint(A, 0.42, 0.46, leg) }); A.add(p);
    // louvred caption / CB strip at the bottom of the overhead (P3, P9)
    this._grille(A, 0, -0.18, 0.36, 0.06);
    // left / right additional panels (air data cocks, wipers, oxygen) - mostly static
    for (const sx of [-1, 1]) {
      const af = this._frame([sx * 0.316, 3.12, -28.55], Math.PI / 3, 0, 0);
      const B = this._anchor(af, 0, 0);
      const l2 = [{ t: sx < 0 ? 'СТАТИКА  ДИНАМИКА' : 'СТЕКЛООЧИСТИТЕЛЬ', x: 0, y: 0.1, s: 0.007 }, { t: sx < 0 ? 'ОСНОВ.  РЕЗЕРВ' : 'КИСЛОРОД', x: 0, y: -0.05, s: 0.007 }];
      if (sx > 0) this._switch(B, -0.04, 0.04, 'СТЕКЛООЧИСТИТЕЛЬ — Silecekler', () => !!this.wipers, (v) => { this.wipers = v; });
      else this._switch(B, -0.04, 0.04, 'СТАТИКА — Statik kaynak (ОСНОВ./РЕЗЕРВ)', () => !!this.altStatic, (v) => { this.altStatic = v; }, { names: ['ОСНОВ.', 'РЕЗЕРВ'] });
      for (let i = 0; i < 3; i++) this.kn.add(B, 0.0 + i * 0.04, -0.01, 0.009, () => i);
      const pp = panel(0.2, 0.46, { color: COL.panelDark, legends: l2, depth: 0.025, px: 1600, paint: this._paint(B, 0.2, 0.46, l2) }); B.add(pp);
    }
  }

  // ------------------------------------------------------------------------------------------------- senior flight engineer (right wall)
  _engineer() {
    const S = () => this.sys.state, set = (p, v) => { try { this.sys.set(p, v); } catch { /* */ } };
    const F = PIT.floor, M = this.M, g = this.group;
    const r = () => this._r || {};
    // lower vertical panel (desk height .. shoulder) + upper sloped panel up into the ceiling curve (P2)
    const lowFr = this._frame([1.56, F + 1.13, -26.45], -0.06, -Math.PI / 2);
    const upFr = this._frame([1.28, F + 1.74, -26.45], 0.85, -Math.PI / 2);
    const A = this._anchor(lowFr, 0, 0), U = this._anchor(upFr, 0, 0);
    const leg = [], legU = [];
    const T = (t, x, y, s = 0.0085) => leg.push({ t, x, y, s });
    const TU = (t, x, y, s = 0.0085) => legU.push({ t, x, y, s });
    // ===== lower panel (w 1.8 x h 0.72) =====
    T('ПРИБОРНАЯ ДОСКА СТАРШЕГО БОРТИНЖЕНЕРА', 0, 0.335, 0.012);
    // -- hydraulics (lower left) + gear signalling --
    T('ГИДРОСИСТЕМА', -0.72, 0.29, 0.01);
    const hF = D.lin(0, 300, -135 * DEG, 135 * DEG);
    for (let i = 0; i < 4; i++) {
      const x = -0.84 + (i % 2) * 0.12, y = 0.2 - Math.floor(i / 2) * 0.13;
      const p = () => ((this.hydPumps[i] && this.eng6.some((e) => e.spool > 0.8)) || S().hydraulics?.auxPump ? (r().hydPress || 0) / 1500 * 210 * (1 - 0.01 * i) : 0);
      this._gauge(A, x, y, 0.042, { name: 'hyd' + i, needles: [{ get: () => hF(p()), len: 0.86, w: 0.1, wide: true }],
        face: (gg) => { D.bg(gg); D.ticks(gg, hF, 0, 300, 10, 0.85, 0.93, 0.02); D.ticks(gg, hF, 0, 300, 50, 0.76, 0.93, 0.035); D.nums(gg, hF, [0, 100, 200, 300], 0.58, 0.15); D.arc(gg, hF, 190, 230, 0.89, 0.07, GRN_); D.text(gg, `ГС-${i + 1}`, 0, 0.3, 0.12); D.text(gg, 'кгс/см²', 0, 0.52, 0.08, DIM); } });
      this.hydGet = this.hydGet || []; this.hydGet[i] = p;
    }
    for (let i = 0; i < 4; i++) {
      const x = -0.86 + i * 0.05;
      this._switch(A, x, -0.08, `НАСОС ГС-${i + 1} — Hidrolik sistem ${i + 1} motor pompası`, () => this.hydPumps[i], (v) => { this.hydPumps[i] = v; }, { guide: `Hyd pump ${i + 1}` });
      T(`Н${i + 1}`, x, -0.05, 0.007);
      this.lamps.add(A, x, -0.12, 0.042, 0.018, 'ОТКАЗ', 'amber', () => !!r().powered && (this.hydGet?.[i]?.() ?? 0) < 120);
    }
    this._switch(A, -0.64, -0.08, 'НАСОСНАЯ СТАНЦИЯ — Elektrikli hidrolik pompası', () => !!S().hydraulics?.auxPump, (v) => set('hydraulics.auxPump', v), { guide: 'Aux hyd pump' });
    T('НС', -0.64, -0.05, 0.007);
    // gear mimic (2 nose + 7 per side)
    T('ШАССИ', -0.75, -0.17, 0.0085);
    const gp = (i) => (r().gear?.posEach?.[i] ?? this.fm.gearPos ?? 1);
    for (let j = 0; j < 2; j++) this.lamps.add(A, -0.758 + j * 0.016, -0.2, 0.013, 0.013, '', 'green', () => gp(0) > 0.98);
    for (let j = 0; j < 7; j++) for (const [sx, i] of [[-1, 1], [1, 2]]) this.lamps.add(A, -0.75 + sx * 0.05, -0.215 - j * 0.016, 0.022, 0.012, '', 'green', () => gp(i) > 0.98);
    for (const [sx, i] of [[-1, 1], [0, 0], [1, 2]]) this.lamps.add(A, -0.75 + sx * 0.05, -0.34, 0.03, 0.014, '', 'red', () => gp(i) > 0.02 && gp(i) < 0.98);
    // -- engine monitoring (centre): profile tachometer UTP-4 (N2), profile EGT TSP-4, round gauge grid (N1, fuel flow, oil) --
    T('КОНТРОЛЬ ДВИГАТЕЛЕЙ', -0.27, 0.29, 0.01);
    const sw = 0.12, sh = 0.2;
    const colX = (k, w) => -w / 2 + w * (k + 0.75) / 6.5 + 0.01;
    const stripFace = (title, lo, hi, step, fmtV, red) => (gg, w, h) => {
      const y0 = -h / 2 + 0.018, y1 = h / 2 - 0.022;
      gg.strokeStyle = '#d9dcd6'; gg.lineWidth = 0.0007;
      for (let v = lo; v <= hi + 1e-6; v += step) { const y = y0 + (v - lo) / (hi - lo) * (y1 - y0); gg.beginPath(); gg.moveTo(-w / 2 + 0.003, y); gg.lineTo(-w / 2 + 0.01, y); gg.stroke(); D.rtext(gg, fmtV(v), -w / 2 + 0.017, y, 0.0052); }
      if (red != null) { const y = y0 + (red - lo) / (hi - lo) * (y1 - y0); gg.strokeStyle = '#ff6a3a'; gg.lineWidth = 0.0014; gg.beginPath(); gg.moveTo(-w / 2 + 0.022, y); gg.lineTo(w / 2 - 0.003, y); gg.stroke(); }
      for (let k = 0; k < 6; k++) { gg.fillStyle = '#181a1b'; gg.fillRect(colX(k, w) - 0.0045, y0, 0.009, y1 - y0); D.rtext(gg, String(k + 1), colX(k, w), -h / 2 + 0.009, 0.006); }
      D.rtext(gg, title, 0, h / 2 - 0.01, 0.0072);
    };
    const bars = (w, h, get, col) => [0, 1, 2, 3, 4, 5].map((k) => ({ x: colX(k, w), y0: -h / 2 + 0.018, y1: h / 2 - 0.022, w: 0.0075, get: () => get(k), color: col }));
    const n2 = (k) => (+r().n2?.[k < 3 ? 0 : 1] || 0) * Math.min(1, this.eng6[k].spool * 1.15);
    const egt = (k) => { const it = +r().itt?.[k < 3 ? 0 : 1] || 0, oat = r().oat ?? 15; return oat + (it - oat) * Math.min(1, this.eng6[k].spool * 1.2); };
    this.G.strip(this._anchor(A, -0.46, 0.15, 0.0055), sw, sh, stripFace('УТП  n ВД %', 0, 110, 10, (v) => (v % 20 ? '' : String(v)), 102), bars(sw, sh, (k) => (r().powered ? n2(k) / 110 : 0), '#e8f2e4'));
    this.G.strip(this._anchor(A, -0.32, 0.15, 0.0055), sw, sh, stripFace('ТСП  Т ГАЗ °C', 0, 1000, 100, (v) => (v % 200 ? '' : String(v / 100)), 860), bars(sw, sh, (k) => (r().powered ? egt(k) / 1000 : 0), '#ffd27a'));
    this.G.strip(this._anchor(A, -0.18, 0.15, 0.0055), sw, sh, stripFace('УПРТ', 0, 120, 10, (v) => (v % 20 ? '' : String(v)), 115), bars(sw, sh, () => (r().powered ? (20 + (S().engine?.throttle ?? 0) * 100) / 120 : 0), '#e8f2e4'));
    // round gauges grid: rows N1 (fan) / fuel flow / oil pressure, 6 columns
    const n1F = D.lin(0, 110, -135 * DEG, 135 * DEG), ffF = D.lin(0, 12000, -135 * DEG, 135 * DEG), opF = D.lin(0, 6, -135 * DEG, 135 * DEG);
    for (let k = 0; k < 6; k++) {
      const x = -0.47 + k * 0.064, sd = k < 3 ? 0 : 1, jit = [0.996, 1.0, 1.003, 1.002, 0.998, 1.004][k];
      const n1 = () => (+r().n1?.[sd] || 0) * this.eng6[k].spool * jit;
      const ff = () => (+r().fuelFlowPph?.[sd] || 0) / 3 * 0.4536 * this.eng6[k].spool * jit;
      this._gauge(A, x, -0.0, 0.027, { name: 'N1-' + k, needles: [{ get: () => n1F(n1()), len: 0.86, w: 0.12, wide: true }],
        face: (gg) => { D.bg(gg); D.ticks(gg, n1F, 0, 110, 10, 0.8, 0.93, 0.04); D.nums(gg, n1F, [0, 40, 80], 0.55, 0.22); D.arc(gg, n1F, 100, 110, 0.88, 0.09, RED_); D.text(gg, 'n1', 0, 0.42, 0.2, DIM); } });
      this._gauge(A, x, -0.07, 0.027, { name: 'FF-' + k, needles: [{ get: () => ffF(ff()), len: 0.86, w: 0.12, wide: true }],
        face: (gg) => { D.bg(gg); D.ticks(gg, ffF, 0, 12000, 2000, 0.8, 0.93, 0.04); D.nums(gg, ffF, [0, 4000, 8000, 12000], 0.55, 0.2, INK, (v) => String(v / 1000)); D.text(gg, 'т/ч', 0, 0.42, 0.2, DIM); } });
      this._gauge(A, x, -0.14, 0.027, { name: 'OP-' + k, needles: [{ get: () => opF(((+r().oilPress?.[sd] || 0) / 14.2) * Math.min(1, this.eng6[k].spool * 1.3)), len: 0.86, w: 0.12, wide: true }],
        face: (gg) => { D.bg(gg); D.ticks(gg, opF, 0, 6, 1, 0.8, 0.93, 0.04); D.nums(gg, opF, [0, 2, 4, 6], 0.55, 0.22); D.text(gg, 'Pм', 0, 0.42, 0.2, DIM); } });
      T(String(k + 1), x, 0.04, 0.009);
    }
    T('n ВЕНТ', -0.53, 0.0, 0.0065); T('РАСХОД', -0.53, -0.07, 0.0065); T('Р МАСЛА', -0.53, -0.14, 0.0065);
    for (let k = 0; k < 6; k++) this.lamps.add(A, -0.47 + k * 0.064, -0.2, 0.05, 0.02, 'ВИБР.', 'amber', () => false);
    for (let k = 0; k < 6; k++) this.lamps.add(A, -0.47 + k * 0.064, -0.226, 0.05, 0.02, 'ДВ ОТКАЗ', 'red', () => this._engOut?.[k]);
    // -- BASK monitoring CRT (amber) + keypad (centre right) --
    T('БАСК', 0.03, 0.29, 0.01);
    const cA = this._anchor(A, 0.06, 0.13, 0.004);
    const bz = rbox(0.22, 0.18, 0.04, 0.01, M.bezel); bz.position.set(0.06, 0.13, -0.0185); A.add(bz); this._crtFrame(A, 0.06, 0.13, 0.19, 0.15);
    this.bask = this._screen(cA, 0.18, 0.14, 320, 248, (gx, w, h) => this._drawBask(gx, w, h));
    const keys = ['ДВ', 'ТОПЛ', 'ГИДР', 'ЭЛ', '1', '2', '3', 'ВВОД'];
    keys.forEach((kk, i) => this._button(A, -0.0 + (i % 4) * 0.04, -0.0 - Math.floor(i / 4) * 0.028, kk, `БАСК klavyesi: ${kk}`, () => { if (i < 4) this.baskPage = i; }, { kind: 'white', w: 0.032, h: 0.02, lit: () => i < 4 && (this.baskPage || 0) === i }));
    // -- fuel quantity (right): SUIT-3 tank gauges + totaliser + CG --
    T('ТОПЛИВОМЕР  СУИТ', 0.5, 0.29, 0.01);
    const qS = (side) => (side ? r().fuelRightLbs : r().fuelLeftLbs) || 0, capS = () => (r().fuelTanks?.sideCapacity || 1);
    const tF = D.lin(0, 1, -135 * DEG, 135 * DEG);
    [['ЛЕВ.', 0], ['ЦЕНТР', -1], ['ПРАВ.', 1]].forEach(([nm, side], i) => {
      const x = 0.32 + i * 0.12;
      const get = () => (side < 0 ? (qS(0) + qS(1)) / 2 / capS() * 0.9 : qS(side) / capS());
      this._gauge(A, x, 0.17, 0.045, { name: 'tank' + i, needles: [{ get: () => tF(clamp(get(), 0, 1)), len: 0.86, w: 0.1, wide: true }],
        windows: [{ x: 0, y: -0.45, w: 0.62, h: 0.22, get: () => (get() * capS() * 0.4536 * (side < 0 ? 0.3 : 0.35) / 1000).toFixed(1), color: '#f4e9c8' }],
        face: (gg) => { D.bg(gg); D.ticks(gg, tF, 0, 1, 0.05, 0.85, 0.93, 0.02); D.ticks(gg, tF, 0, 1, 0.25, 0.76, 0.93, 0.035); D.nums(gg, tF, [0, 0.5, 1], 0.58, 0.15, INK, (v) => (v === 0 ? '0' : v === 1 ? 'П' : '½')); D.window(gg, 0, 0.45, 0.64, 0.24); D.text(gg, 'т', 0, 0.2, 0.1, DIM); } });
      T(nm, x, 0.23, 0.0085);
    });
    this.G.windows.push({ gauge: { anchor: A, r: 1 }, x: 0.44, y: 0.06, w: 0.18, h: 0.034, get: () => `${((r().fuelTotalLbs || 0) * 0.4536 / 1000).toFixed(1)} т`, color: '#ffb84a', last: null });
    T('ОБЩИЙ ОСТАТОК', 0.44, 0.09, 0.0075);
    this.G.windows.push({ gauge: { anchor: A, r: 1 }, x: 0.66, y: 0.06, w: 0.12, h: 0.034, get: () => `${(27 + (this.fm.controls.trim || 0) * 3).toFixed(1)}%`, color: '#ffb84a', last: null });
    T('ЦЕНТРОВКА САХ', 0.66, 0.09, 0.0075);
    // -- cross-check flight instruments (altimeter VM-15, KUS, VR-30) [S6] --
    const kF = (v) => (clamp(v, 0, 1100) / 1100) * 300 * DEG;
    this._gauge(A, 0.3, -0.06, 0.04, { name: 'KUS-E', needles: [{ get: (R) => kF((R.ias || 0) * KMH), len: 0.86, w: 0.1, wide: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, kF, 0, 1100, 50, 0.84, 0.93, 0.02); D.nums(gg, kF, [0, 200, 400, 600, 800, 1000], 0.6, 0.13, INK, (v) => String(v / 100)); D.text(gg, 'КУС', 0, 0.35, 0.11); } });
    this._gauge(A, 0.4, -0.06, 0.04, { name: 'VM-E', needles: [{ get: (R) => ((Math.max(0, R.altitude || 0) * M_FT % 1000) / 1000) * Math.PI * 2, len: 0.86, w: 0.08, wide: true, wrap: true }, { get: (R) => (Math.max(0, R.altitude || 0) * M_FT / 10000) * Math.PI * 2, len: 0.55, w: 0.12 }],
      face: (gg) => { D.bg(gg); const f = (v) => (v / 10) * Math.PI * 2; D.ticks(gg, f, 0, 9, 1, 0.77, 0.93, 0.04); D.nums(gg, f, [0, 2, 4, 6, 8], 0.62, 0.18); D.text(gg, 'ВМ-15', 0, 0.35, 0.1, DIM); } });
    this._gauge(A, 0.5, -0.06, 0.04, { name: 'VR-E', needles: [{ get: (R) => -Math.PI / 2 + clamp((R.vsi || 0) * 0.00508 / 30, -1, 1) * 165 * DEG, len: 0.86, w: 0.08, wide: true }],
      face: (gg) => { const f = (v) => -Math.PI / 2 + v / 30 * 165 * DEG; D.bg(gg); D.ticks(gg, f, -30, 30, 5, 0.8, 0.93, 0.03); D.nums(gg, f, [-30, -15, 0, 15, 30], 0.6, 0.15, INK, (v) => String(Math.abs(v))); D.text(gg, 'ВР-30', 0.25, -0.3, 0.1); } });
    this._denseEngineer(A, U, leg, legU);
    const p = panel(1.9, 0.72, { color: COL.panel, legends: leg, depth: 0.03, px: 1300, paint: this._paint(A, 1.9, 0.72, leg) }); p.position.z = -0.002; A.add(p);
    // ===== upper sloped panel (w 1.9 x h 0.75): fire / fuel mimic / start, APU, air, anti-ice =====
    TU('ПРОТИВОПОЖАРНАЯ СИСТЕМА', -0.72, 0.33, 0.01);
    for (let k = 0; k < 6; k++) {
      const x = -0.86 + (k % 3) * 0.075, y = 0.27 - Math.floor(k / 3) * 0.1;
      this.lamps.add(U, x, y, 0.06, 0.024, `ПОЖАР\nДВ ${k + 1}`, 'red', () => false);
      this._button(U, x, y - 0.035, 'ОЧЕР.1', `ПОЖАРОТУШЕНИЕ ДВ ${k + 1} — söndürme 1. kademe (kapaklı)`, () => { this.msg = 'Yangın yok — söndürücü korundu'; }, { kind: 'white', w: 0.04, h: 0.018 });
      this._guard(U, x + 0.032, y - 0.035);
    }
    this.lamps.add(U, -0.86, 0.06, 0.06, 0.024, 'ПОЖАР\nВСУ', 'red', () => false);
    this.lamps.add(U, -0.785, 0.06, 0.06, 0.024, 'ПОЖАР\nГРУЗ.', 'red', () => false);
    // fuel mimic: yellow outline of the six-engined aircraft on black, pumps / valves on it [P2]
    TU('ТОПЛИВНАЯ СИСТЕМА', -0.2, 0.33, 0.01);
    const mA = this._anchor(U, -0.2, 0.08, 0.003);
    const mim = this._mimic(0.62, 0.42); mim.position.z = 0.0; mA.add(mim);
    for (let i = 0; i < 4; i++) {
      const x = -0.2 + [-0.2, -0.07, 0.07, 0.2][i];
      this._switch(U, x, 0.13, `ПОДКАЧИВАЮЩИЕ НАСОСЫ ${i + 1} — Yakıt pompaları grup ${i + 1}`, () => this.pumps[i], (v) => { this.pumps[i] = v; }, { guide: `Fuel pumps ${i + 1}` });
      this.lamps.add(U, x, 0.095, 0.04, 0.016, 'ДАВЛ', 'green', () => this.pumps[i] && !!r().powered);
    }
    this._switch(U, -0.2, -0.02, 'КОЛЬЦЕВАНИЕ — Yakıt çapraz besleme (crossfeed)', () => !!S().fuel?.crossfeed, (v) => set('fuel.crossfeed', v), { guide: 'Crossfeed' });
    this.lamps.add(U, -0.2, -0.06, 0.06, 0.018, 'КОЛЬЦЕВ.', 'amber', () => !!S().fuel?.crossfeed);
    // fuel shut-off (stop-cock / fire valve) per engine, on the mimic at each engine [inferred]
    const engPos = [-0.29, -0.2, -0.11, 0.11, 0.2, 0.29];
    for (let k = 0; k < 6; k++) {
      const e = this.eng6[k], x = -0.2 + engPos[k] * 0.95;
      this._switch(U, x, 0.215 - Math.abs(engPos[k]) * 0.35, `СТОП-КРАН ${k + 1} — Motor ${k + 1} yakıt kesme vanası`, () => e.cock, (v) => { e.cock = v; this._syncFuel(); }, { guide: `Fuel cock ${k + 1}`, names: ['ЗАКР', 'ОТКР'] });
    }
    // engine start (upper right) [S7]
    TU('ЗАПУСК ДВИГАТЕЛЕЙ', 0.5, 0.33, 0.01);
    for (let k = 0; k < 6; k++) {
      const x = 0.28 + k * 0.07;
      this._button(U, x, 0.27, `ЗАПУСК\n${k + 1}`, `ЗАПУСК ДВ ${k + 1} — Motor ${k + 1} marş (APU havası + batarya)`, () => this._startEngine(k), { guide: `Engine ${k + 1} start`, kind: 'white', w: 0.05, h: 0.03, lit: () => this._startLit(k) });
      this.lamps.add(U, x, 0.23, 0.05, 0.02, 'РАБОТА', 'green', () => this.eng6[k].spool > 0.9);
    }
    this._switch(U, 0.28, 0.17, 'ЗАЖИГАНИЕ — Sürekli ateşleme', () => !!S().engine1?.ign, (v) => { set('engine1.ign', v); set('engine2.ign', v); }, { guide: 'Ignition' });
    TU('ЗАЖИГ.', 0.28, 0.2, 0.0068);
    this._button(U, 0.35, 0.17, 'ПРЕКР.\nЗАПУСК', 'ПРЕКРАЩЕНИЕ ЗАПУСКА — marşı kes', () => { try { this.sys.press('engine1.abort'); this.sys.press('engine2.abort'); } catch { /* */ } this.eng6.forEach((e) => { if (e.spool < 0.5) e.started = false; }); }, { kind: 'amber', w: 0.05, h: 0.026 });
    // APU (2 x TA-12 on the An-225; one control set) + bleed
    TU('ВСУ  ТА-12', 0.52, 0.2, 0.0085);
    this._switch(U, 0.45, 0.15, 'ВСУ — APU ana şalter', () => this.apu.master, (v) => { this.apu.master = v; if (!v) { this.apu.starting = false; this.apu.bleed = false; } }, { guide: 'APU' });
    this._button(U, 0.52, 0.15, 'ЗАПУСК\nВСУ', 'ЗАПУСК ВСУ — APU marş (25 s)', () => { if (this.apu.master && S().electrical?.battery && this.apu.run < 0.99) this.apu.starting = true; else if (!S().electrical?.battery) this.msg = 'Önce akü (АККУМУЛЯТОРЫ)'; else if (!this.apu.master) this.msg = 'Önce ВСУ şalteri'; }, { guide: 'APU start', kind: 'white', w: 0.05, h: 0.028, lit: () => this.apu.starting });
    this._switch(U, 0.59, 0.15, 'ОТБОР ВОЗДУХА ВСУ — APU havası (motor marşı)', () => this.apu.bleed, (v) => { this.apu.bleed = v; }, { guide: 'APU bleed' });
    this.lamps.add(U, 0.67, 0.165, 0.06, 0.022, 'ВСУ\nРАБОТАЕТ', 'green', () => this.apu.run > 0.99);
    this.lamps.add(U, 0.67, 0.135, 0.06, 0.022, 'ВОЗДУХ\nВСУ', 'green', () => this.apu.run > 0.99 && this.apu.bleed);
    const aF = D.lin(0, 800, -135 * DEG, 135 * DEG);
    this._gauge(U, 0.8, 0.15, 0.035, { name: 'apuEgt', needles: [{ get: () => aF(this.apu.run > 0.05 ? 150 + this.apu.run * 430 : 15), len: 0.86, w: 0.1, wide: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, aF, 0, 800, 100, 0.8, 0.93, 0.03); D.nums(gg, aF, [0, 400, 800], 0.56, 0.17, INK, (v) => String(v / 100)); D.text(gg, 'Т ВСУ', 0, 0.42, 0.12); } });
    // air conditioning / pressurisation / anti-ice
    TU('СКВ · ГЕРМЕТИЗАЦИЯ · ПОС', 0.5, 0.06, 0.0085);
    const loc = [['СКВ ЛЕВ — Klima sol', 'condL'], ['СКВ ПРАВ — Klima sağ', 'condR'], ['ГЕРМЕТИЗАЦИЯ — Basınçlandırma', 'press'], ['ПОС ДВИГАТЕЛЕЙ — Motor buz önleme', 'eng'], ['ПОС КРЫЛА — Kanat buz önleme', 'wing']];
    loc.forEach(([lbl, k], i) => {
      const x = 0.3 + i * 0.08, get = () => (k === 'eng' || k === 'wing' ? this.antiIce[k] : !!this.air?.[k]);
      this._switch(U, x, 0.0, lbl, get, (v) => { if (k === 'eng' || k === 'wing') this.antiIce[k] = v; else (this.air ||= {})[k] = v; }, { guide: k === 'eng' ? 'Engine anti-ice' : k === 'press' ? 'Pressurisation' : undefined });
      TU(lbl.split(' — ')[0].replace('ГЕРМЕТИЗАЦИЯ', 'ГЕРМЕТ.').replace('ДВИГАТЕЛЕЙ', 'ДВ'), x, 0.033, 0.0058);
    });
    const cabF = D.lin(0, 4000, -135 * DEG, 135 * DEG);
    this._gauge(U, 0.75, -0.04, 0.035, { name: 'cabAlt', needles: [{ get: (R) => cabF(this.air?.press ? Math.min(2400, Math.max(0, (R.altitude || 0) * M_FT * 0.22)) : Math.max(0, (R.altitude || 0) * M_FT)), len: 0.86, w: 0.1, wide: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, cabF, 0, 4000, 500, 0.8, 0.93, 0.03); D.nums(gg, cabF, [0, 1000, 2000, 3000, 4000], 0.56, 0.14, INK, (v) => String(v / 1000)); D.text(gg, 'Н КАБ', 0, 0.42, 0.12); D.text(gg, 'км', 0, -0.3, 0.1, DIM); } });
    const pu = panel(1.9, 0.75, { color: COL.panel, legends: legU, depth: 0.03, px: 1300, paint: this._paint(U, 1.9, 0.75, legU) }); pu.position.z = -0.002; U.add(pu);
    // louvred lamp hoods across the lower edge of the upper panel (P2)
    for (let i = 0; i < 4; i++) this._grille(U, -0.85 + i * 0.12, -0.3, 0.1, 0.06);
    // desk (wood grain) under the panels, books / headset
    const desk = rbox(0.55, 0.035, 1.9, 0.01, M.wood); desk.position.set(1.3, F + 0.74, -26.45); g.add(desk);
    const deskFront = rbox(0.03, 0.7, 1.9, 0.01, M.console); deskFront.position.set(1.04, F + 0.37, -26.45); g.add(deskFront);
    const book = rbox(0.21, 0.02, 0.3, 0.004, new THREE.MeshStandardMaterial({ color: 0x6a1f22, roughness: 0.8 })); book.position.set(1.3, F + 0.767, -25.9); book.rotation.y = 0.2; g.add(book);
    const pad = rbox(0.22, 0.008, 0.3, 0.003, new THREE.MeshStandardMaterial({ color: 0xdedbd0, roughness: 0.9 })); pad.position.set(1.28, F + 0.761, -26.3); pad.rotation.y = -0.1; g.add(pad);
    this._electrical();
  }

  // electrical / equipment engineer (right wall, aft) + circuit-breaker wall [S5, S7, P2]
  // forward end of the engineer station, right behind the F/O seat: tall panel facing aft / inboard with a rounded top
  // (photo an225_03 right: fuel quantity digits, switch matrix, red guarded switches, round dials), down to the floor
  _engEnd() {
    const F = PIT.floor, M = this.M, g = this.group, Dn = this.Dn, r = () => this._r || {};
    const fr = this._frame([0.93, F + 1.0, -27.3], 0, -0.15);
    const A = this._anchor(fr, 0, 0), leg = [];
    const T = (t, x, y, s = 0.0085) => leg.push({ t, x, y, s });
    T('ТОПЛИВОМЕР  СУИТ', 0, 0.375, 0.0095);
    // fuel: total + per-group quantity digits (live), consumption order lamps
    const fuelT = () => ((r().fuelTotalLbs || 0) * 0.4536 / 1000).toFixed(1).padStart(5, ' ');
    this.G.windows.push({ gauge: { anchor: A, r: 1 }, x: 0.11, y: 0.0, w: 0.1, h: 0.03, get: fuelT, color: '#ff8a3a', bg: '#100804', last: null });
    T('Т', 0.11, 0.03, 0.008);
    for (let i = 0; i < 6; i++) this.G.windows.push({ gauge: { anchor: A, r: 1 }, x: 0.06 + (i % 2) * 0.1, y: -0.05 - Math.floor(i / 2) * 0.032, w: 0.085, h: 0.024, get: () => (((i % 2 ? r().fuelRightLbs : r().fuelLeftLbs) || 0) * 0.4536 / 3000).toFixed(1).padStart(4, ' '), color: '#ff8a3a', bg: '#100804', size: 0.75, last: null });
    // switch matrix (6 engines x 3: pumps / valves / crossfeed) + lamp rows
    for (let rr = 0; rr < 3; rr++) Dn.switches(A, -0.16, 0.295 - rr * 0.07, 6, 0.064, { legend: leg, label: (i) => (rr === 0 ? `${i + 1}` : ['НАС', 'КЛ', 'ПЕР'][rr]) });
    Dn.lamps(A, -0.16, 0.34, 6, 0.064, 0.05, 0.018, LAMP_TXT.eng, ['amber', 'green']);
    Dn.lamps(A, -0.16, 0.115, 6, 0.064, 0.05, 0.02, ['РАСХОД', 'ОЧЕРЕДЬ', 'ПОДКАЧ', 'КОЛЬЦ.', 'ДРЕН.', 'ЗАПРАВ'], 'white', (i) => i < 3 && this.eng6.some((e) => e.spool > 0.5));
    // round dials: fuel temperature, fuel pressure, flow (live)
    Dn.gauge(A, -0.15, 0.0, 0.042, 11, () => 0.4);
    Dn.gauge(A, -0.05, 0.0, 0.032, 12, (R) => ((R.hydPress || 0) / 1500 * 0.75));
    Dn.gauge(A, -0.11, -0.115, 0.04, 14, (R) => (+(R.oilTemp?.[0]) || 15) / 150);
    // red guarded switch row (fire / emergency cut-off) and a bottom dial
    Dn.switches(A, -0.17, -0.205, 6, 0.042, { guard: true, legend: leg, label: (i) => `ПК${i + 1}` });
    Dn.gauge(A, 0.0, -0.3, 0.04, 6);
    Dn.knobs(A, 0.13, -0.3, 2, 0.06, 0.012);
    T('ПРОТИВОПОЖАРНАЯ СИСТЕМА', -0.065, -0.165, 0.007);
    const W = 0.48, H = 0.8;
    const p = panel(W, H, { color: COL.panel, legends: leg, depth: 0.03, px: 1600, r: 0.05, paint: this._paint(A, W, H, leg) }); A.add(p);
    // rounded top cap and the cabinet below (placard, louvres), side filler to the wall panels
    const topF = rbox(W + 0.02, 0.03, 0.06, 0.012, M.panelDark); topF.position.set(0, H / 2 + 0.01, -0.03); A.add(topF);
    const cab = this._anchor(fr, 0, -0.66, 0);
    const lc = [{ t: 'СИГНАЛИЗАЦИЯ  ВЫКЛ', x: 0, y: 0.14, s: 0.009 }];
    const pc = panel(W, 0.52, { color: COL.panelDark, legends: lc, depth: 0.05, px: 900, r: 0.01, paint: this._paint(cab, W, 0.52, lc, { density: 0.5 }) }); cab.add(pc);
    // sloped upper panels running forward over the curtains on both walls (photo an225_03 top corners, an124_08)
    for (const [sx, z0, z1] of [[-1, -26.95, -28.55], [1, -27.4, -28.55]]) {
      const len = z0 - z1, uf = this._frame([sx * 1.28, F + 1.74, (z0 + z1) / 2], 0.85, sx * -Math.PI / 2), U = this._anchor(uf, 0, 0), lu = [];
      lu.push({ t: sx < 0 ? 'АЗС  НАВИГАЦИЯ' : 'АЗС  ЭЛЕКТРОСИСТЕМА', x: 0, y: 0.33, s: 0.011 });
      Dn.switches(U, -len / 2 + 0.08, 0.2, Math.floor((len - 0.16) / 0.05), 0.05, { guard: (i) => i % 4 === 1, tags: sx > 0 ? (i) => i % 2 === 0 : (i) => i % 5 === 2, legend: lu });
      Dn.breakers(U, -len / 2 + 0.08, 0.05, 3, Math.floor((len - 0.16) / 0.035), 0.035, 0.04);
      Dn.lamps(U, -len / 2 + 0.1, -0.1, Math.floor((len - 0.2) / 0.06), 0.06, 0.045, 0.018, LAMP_TXT.oh, ['amber', 'green', 'white']);
      const pu = panel(len, 0.75, { color: COL.panel, legends: lu, depth: 0.03, px: 1100, paint: this._paint(U, len, 0.75, lu, { density: 0.8 }) }); U.add(pu);
    }
    const side = rbox(0.05, 1.45, 0.42, 0.015, M.panelDark); side.position.set(1.25, F + 0.73, -27.35); side.rotation.y = -0.55; g.add(side);
  }

  _electrical() {
    const S = () => this.sys.state, set = (p, v) => { try { this.sys.set(p, v); } catch { /* */ } };
    const F = PIT.floor, M = this.M, g = this.group;
    const fr = this._frame([1.56, F + 1.15, -24.95], -0.06, -Math.PI / 2);
    const A = this._anchor(fr, 0, 0);
    const leg = [];
    const T = (t, x, y, s = 0.0085) => leg.push({ t, x, y, s });
    T('ЭЛЕКТРОСНАБЖЕНИЕ', 0, 0.3, 0.012);
    // batteries (guarded), generators 1-6 with fail lamps, PNK (avionics), ground power
    this._switch(A, -0.38, 0.2, 'АККУМУЛЯТОРЫ — Akü (batarya)', () => !!S().electrical?.battery, (v) => set('electrical.battery', v), { guide: 'Battery', guard: true });
    T('АККУМ.', -0.38, 0.24, 0.0075);
    this._switch(A, -0.3, 0.2, 'АЭРОДР. ПИТАНИЕ — Yer güç ünitesi', () => !!this.gpu, (v) => { this.gpu = v; });
    T('АЭР.ПИТ.', -0.3, 0.24, 0.0075);
    this._switch(A, -0.22, 0.2, 'ПНК — Avionik (uçuş-navigasyon kompleksi)', () => !!S().electrical?.avionics, (v) => set('electrical.avionics', v), { guide: 'Avionics' });
    T('ПНК', -0.22, 0.24, 0.0075);
    for (let k = 0; k < 6; k++) {
      const x = -0.1 + k * 0.07;
      this._switch(A, x, 0.2, `ГЕН ${k + 1} — Jeneratör ${k + 1} (СГС-90)`, () => this.gens[k], (v) => { this.gens[k] = v; this._syncGens(); }, { guide: `Gen ${k + 1}` });
      T(`ГЕН ${k + 1}`, x, 0.24, 0.0075);
      this.lamps.add(A, x, 0.155, 0.05, 0.02, 'ОТКАЗ', 'amber', () => !this._genOn(k));
    }
    const vF = D.lin(0, 32, -135 * DEG, 135 * DEG), aF = D.lin(0, 400, -135 * DEG, 135 * DEG), fF = D.lin(380, 420, -135 * DEG, 135 * DEG);
    this._gauge(A, -0.32, 0.05, 0.042, { name: 'volt', needles: [{ get: (R) => vF(R.volts || 0), len: 0.86, w: 0.1, wide: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, vF, 0, 32, 2, 0.84, 0.93, 0.02); D.nums(gg, vF, [0, 8, 16, 24, 32], 0.58, 0.15); D.arc(gg, vF, 26, 29, 0.89, 0.07, GRN_); D.text(gg, 'В', 0, 0.35, 0.14); } });
    this._gauge(A, -0.2, 0.05, 0.042, { name: 'amp', needles: [{ get: (R) => aF((R.altAmps || 0) * 3), len: 0.86, w: 0.1, wide: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, aF, 0, 400, 20, 0.84, 0.93, 0.02); D.nums(gg, aF, [0, 100, 200, 300, 400], 0.58, 0.14); D.text(gg, 'А', 0, 0.35, 0.14); } });
    this._gauge(A, -0.08, 0.05, 0.042, { name: 'freq', needles: [{ get: () => fF(this.gens.some((x, k) => this._genOn(k)) ? 400 : 380), len: 0.86, w: 0.1, wide: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, fF, 380, 420, 2, 0.84, 0.93, 0.02); D.nums(gg, fF, [380, 400, 420], 0.58, 0.14); D.text(gg, 'Гц', 0, 0.35, 0.13); } });
    this.lamps.add(A, 0.08, 0.05, 0.07, 0.026, 'РАЗРЯД\nАККУМ.', 'amber', () => !!this._r?.annunciators?.lowVolts);
    this.lamps.add(A, 0.16, 0.05, 0.07, 0.026, 'ШИНА\nОБЕСТОЧ.', 'red', () => !!S().electrical?.battery && !this._r?.powered);
    const p = panel(0.95, 0.68, { color: COL.panel, legends: leg, depth: 0.03, px: 1400, paint: this._paint(A, 0.95, 0.68, leg) }); p.position.z = -0.002; A.add(p);
    const desk = rbox(0.5, 0.035, 0.95, 0.01, M.wood); desk.position.set(1.32, F + 0.74, -24.95); g.add(desk);
    // CB wall (АЗС) at the rear right, rows of black breakers
    const cb = this._frame([1.5, F + 1.3, -24.2], 0, -Math.PI / 2 + 0.5);
    const cp = panel(0.6, 1.0, { color: COL.panel, legends: [{ t: 'АЗС', x: 0, y: 0.46, s: 0.02 }], depth: 0.02, px: 900, paint: this._paint(cb, 0.6, 1.0, [{ t: 'АЗС', x: 0, y: 0.46, s: 0.02 }], { density: 0.6 }) }); cb.add(cp);
    const geos = [];
    for (let rr = 0; rr < 18; rr++) for (let q = 0; q < 10; q++) { const k = new THREE.CylinderGeometry(0.0065, 0.0065, 0.014, 8); k.rotateX(Math.PI / 2); k.translate(-0.25 + q * 0.055, 0.4 - rr * 0.048, 0.007); geos.push(k); }
    cb.add(new THREE.Mesh(mergeSimple(geos), M.black));
  }

  // fuel mimic: yellow outline planform with six engines on black (engineer's upper panel)
  _mimic(w, h) {
    const c = document.createElement('canvas'); c.width = 768; c.height = Math.round(768 * h / w);
    const g = c.getContext('2d'), W = c.width, H = c.height;
    g.fillStyle = '#0c0d0e'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#e2b52a'; g.lineWidth = 5; g.lineJoin = 'round';
    const X = (u) => W / 2 + u * W / 2, Y = (v) => H / 2 - v * H / 2;
    g.beginPath(); // fuselage + wings
    g.moveTo(X(-0.04), Y(0.95)); g.lineTo(X(0.04), Y(0.95)); g.lineTo(X(0.06), Y(0.35)); g.lineTo(X(0.95), Y(-0.05)); g.lineTo(X(0.95), Y(-0.18)); g.lineTo(X(0.06), Y(0.05));
    g.lineTo(X(0.05), Y(-0.6)); g.lineTo(X(0.3), Y(-0.8)); g.lineTo(X(0.3), Y(-0.9)); g.lineTo(X(-0.3), Y(-0.9)); g.lineTo(X(-0.3), Y(-0.8)); g.lineTo(X(-0.05), Y(-0.6));
    g.lineTo(X(-0.06), Y(0.05)); g.lineTo(X(-0.95), Y(-0.18)); g.lineTo(X(-0.95), Y(-0.05)); g.lineTo(X(-0.06), Y(0.35)); g.closePath(); g.stroke();
    for (const u of [-0.29, -0.2, -0.11, 0.11, 0.2, 0.29]) { const ux = u / 0.32 * 0.85; g.strokeRect(X(ux) - 12, Y(0.12 - Math.abs(ux) * 0.18) - 30, 24, 46); }
    g.strokeStyle = '#c9cdc7'; g.lineWidth = 3; // fuel lines
    g.beginPath(); g.moveTo(X(-0.8), Y(-0.15)); g.lineTo(X(0.8), Y(-0.15)); g.stroke();
    g.fillStyle = '#c9cdc7'; g.font = `600 22px ${FONT}`; g.textAlign = 'center';
    g.fillText('ЛЕВ. ГРУППА', X(-0.5), Y(-0.45)); g.fillText('ПРАВ. ГРУППА', X(0.5), Y(-0.45)); g.fillText('КОЛЬЦЕВАНИЕ', X(0), Y(-0.28));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.55 });
    m.userData.panelLit = true;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  }

  // amber BASK CRT (engineer): engine / fuel / hydraulic / electric pages
  _drawBask(g, w, h) {
    const r = this._r || {};
    g.fillStyle = '#0d0700'; g.fillRect(0, 0, w, h);
    if (!r.powered) return;
    g.fillStyle = '#3a2408'; g.fillRect(0, 0, w, h);
    const A = (a) => `rgba(255,${Math.round(176)},${Math.round(64)},${a})`;
    const T = (t, x, y, al = 'left', s = 14, a = 1) => { g.font = `600 ${s}px ${FONT}`; g.fillStyle = A(a); g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x, y); };
    const page = this.baskPage || 0;
    T(['БАСК  ДВИГАТЕЛИ', 'БАСК  ТОПЛИВО', 'БАСК  ГИДРОСИСТЕМА', 'БАСК  ЭЛЕКТРОСИСТЕМА'][page], w / 2, 14, 'center', 15);
    if (page === 0) {
      T('ДВ    n1    n2    Тг    Gт    ВИБР', 8, 40, 'left', 13, 0.8);
      for (let k = 0; k < 6; k++) {
        const sd = k < 3 ? 0 : 1, sp = this.eng6[k].spool;
        const n1 = (+r.n1?.[sd] || 0) * sp, n2 = (+r.n2?.[sd] || 0) * Math.min(1, sp * 1.15), it = (+r.itt?.[sd] || 0) * Math.min(1, sp * 1.2), ff = (+r.fuelFlowPph?.[sd] || 0) / 3 * 0.4536 * sp;
        const vib = sp > 0.5 ? 0.6 + 0.25 * Math.sin(k * 3.1) : 0;
        T(`${k + 1}   ${n1.toFixed(1).padStart(5)} ${n2.toFixed(1).padStart(5)} ${String(Math.round(it)).padStart(4)} ${String(Math.round(ff)).padStart(5)}  ${vib.toFixed(1)}`, 8, 66 + k * 26, 'left', 14);
      }
    } else if (page === 1) {
      const L = (r.fuelLeftLbs || 0) * 0.4536 / 1000, R = (r.fuelRightLbs || 0) * 0.4536 / 1000;
      T(`ЛЕВ  ${L.toFixed(1)} т`, 10, 60); T(`ПРАВ ${R.toFixed(1)} т`, 10, 86); T(`ОБЩ  ${(L + R).toFixed(1)} т`, 10, 118);
      T(`РАСХ ${(((+r.fuelFlowPph?.[0] || 0) + (+r.fuelFlowPph?.[1] || 0)) * 0.4536 / 1000).toFixed(2)} т/ч`, 10, 150);
      T(`НАСОСЫ ${this.pumps.map((p) => (p ? 'I' : '0')).join(' ')}   КОЛЬЦ ${this.sys.state.fuel?.crossfeed ? 'ОТКР' : 'ЗАКР'}`, 10, 182);
    } else if (page === 2) {
      for (let i = 0; i < 4; i++) T(`ГС-${i + 1}  ${String(Math.round(this.hydGet?.[i]?.() ?? 0)).padStart(3)} кгс/см²   НАСОС ${this.hydPumps[i] ? 'ВКЛ' : 'ОТКЛ'}`, 10, 60 + i * 30);
    } else {
      T(`U ШИНЫ  ${(r.volts || 0).toFixed(1)} В`, 10, 60); T(`ГЕН  ${this.gens.map((x, k) => (this._genOn(k) ? 'I' : x ? '-' : '0')).join(' ')}`, 10, 90);
      T(`ВСУ  ${this.apu.run > 0.99 ? 'РАБОТА' : this.apu.starting ? 'ЗАПУСК ' + Math.round(this.apu.run * 100) + '%' : 'ОТКЛ'}`, 10, 120); T(`ПНК  ${this.sys.state.electrical?.avionics ? 'ВКЛ' : 'ОТКЛ'}`, 10, 150);
    }
    T(new Date().toTimeString().slice(0, 8), w - 8, h - 12, 'right', 12, 0.7);
  }

  // ------------------------------------------------------------------------------------------------- navigator / radio operator (left wall)
  _navStations() {
    const F = PIT.floor, M = this.M, g = this.group;
    const r = () => this._r || {};
    // navigator: first desk behind the captain, facing port: INS (A-826 / PUISh), nav computer, radar repeater, instruments
    const fr = this._frame([-1.56, F + 1.13, -26.45], -0.06, Math.PI / 2);
    const A = this._anchor(fr, 0, 0);
    const upFr = this._frame([-1.28, F + 1.74, -26.45], 0.85, Math.PI / 2);
    const U = this._anchor(upFr, 0, 0);
    const leg = [{ t: 'ШТУРМАН', x: 0, y: 0.33, s: 0.014 }, { t: 'ПУИШ  А-826', x: -0.3, y: 0.28, s: 0.01 }, { t: 'РЛС  А-822', x: 0.25, y: 0.28, s: 0.01 }];
    // INS control-display (green digits) with keypad
    const rows = [['ШИРОТА', () => `${(45 + this.fm.pos[2] / -111000).toFixed(3)}`], ['ДОЛГОТА', () => `${(30 + this.fm.pos[0] / 78000).toFixed(3)}`], ['ПУТЬ', () => `${wrap360(r().track || 0)}°`], ['W км/ч', () => String(Math.round((r().gs || 0) * KMH))], ['УС', () => `${Math.round((((r().track || 0) - (r().heading || 0) + 540) % 360) - 180)}°`]];
    rows.forEach(([t, get], i) => { leg.push({ t, x: -0.36, y: 0.22 - i * 0.04, s: 0.0075, a: 'right' }); this.G.windows.push({ gauge: { anchor: A, r: 1 }, x: -0.27, y: 0.22 - i * 0.04, w: 0.14, h: 0.03, get, color: '#9dffb0', bg: '#04140a', last: null }); });
    for (let i = 0; i < 12; i++) this.lamps.add(A, -0.36 + (i % 4) * 0.035, -0.02 - Math.floor(i / 4) * 0.026, 0.028, 0.02, ['1', '2', '3', 'ВВ', '4', '5', '6', 'СБ', '7', '8', '9', '0'][i], 'white', () => false, { button: true, z: 0.009 });
    // radar repeater (round green PPI)
    const sA = this._anchor(A, 0.25, 0.12, 0.004);
    const bz = rbox(0.22, 0.22, 0.04, 0.02, M.bezel); bz.position.set(0.25, 0.12, -0.0185); A.add(bz); this._crtFrame(A, 0.25, 0.12, 0.19, 0.19);
    this.radar = this._screen(sA, 0.18, 0.18, 256, 256, (gx, w, h) => { gx.fillStyle = '#021006'; gx.fillRect(0, 0, w, h); if (!r().avionicsPowered) return; const G = (a) => `rgba(110,255,130,${a})`; this._drawRadar(gx, w, h, G, (t, x, y, al = 'left', s = 13) => { gx.font = `600 ${s}px ${FONT}`; gx.fillStyle = G(1); gx.textAlign = al; gx.textBaseline = 'middle'; gx.fillText(t, x, y); }); });
    // navigator's flight instruments (KUS, VM-15, HSI repeater) [S6]
    const kF = (v) => (clamp(v, 0, 1100) / 1100) * 300 * DEG;
    this._gauge(A, -0.05, 0.18, 0.04, { name: 'KUS-N', needles: [{ get: (R) => kF((R.ias || 0) * KMH), len: 0.86, w: 0.1, wide: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, kF, 0, 1100, 50, 0.84, 0.93, 0.02); D.nums(gg, kF, [0, 200, 400, 600, 800, 1000], 0.6, 0.13, INK, (v) => String(v / 100)); D.text(gg, 'КУС', 0, 0.35, 0.11); } });
    this._gauge(A, 0.05, 0.18, 0.04, { name: 'VM-N', needles: [{ get: (R) => ((Math.max(0, R.altitude || 0) * M_FT % 1000) / 1000) * Math.PI * 2, len: 0.86, w: 0.08, wide: true, wrap: true }],
      face: (gg) => { D.bg(gg); const f = (v) => (v / 10) * Math.PI * 2; D.ticks(gg, f, 0, 9, 1, 0.77, 0.93, 0.04); D.nums(gg, f, [0, 2, 4, 6, 8], 0.62, 0.18); D.text(gg, 'ВМ-15', 0, 0.35, 0.1, DIM); } });
    this._gauge(A, 0.0, 0.07, 0.045, { name: 'HSI-N', needles: [{ get: (R) => -(R.heading || 0) * DEG, len: 0.0, w: 0.0 }],
      face: (gg) => { D.bg(gg); D.text(gg, 'КУРС', 0, -0.4, 0.13); D.text(gg, 'ПНП', 0, 0.4, 0.11, DIM); } });
    this.G.windows.push({ gauge: { anchor: A, r: 1 }, x: 0.0, y: 0.07, w: 0.05, h: 0.022, get: (R) => String(wrap360(R.heading || 0)).padStart(3, '0'), color: '#f4e9c8', last: null });
    for (let i = 0; i < 6; i++) this.kn.add(A, -0.08 + (i % 3) * 0.06, -0.06 - Math.floor(i / 3) * 0.06, 0.011, () => i * 0.7);
    leg.push({ t: 'АРК · ДИСС · РСБН', x: 0.0, y: -0.02, s: 0.0075 });
    const p = panel(0.95, 0.72, { color: COL.panel, legends: leg, depth: 0.03, px: 1400, paint: this._paint(A, 0.95, 0.72, leg) }); p.position.z = -0.002; A.add(p);
    const puL = [{ t: 'СПУ', x: -0.3, y: 0.3, s: 0.012 }, { t: 'АЗС ШТУРМАНА', x: 0.2, y: 0.3, s: 0.01 }]; const pu = panel(0.95, 0.75, { color: COL.panel, legends: puL, depth: 0.03, px: 1300, paint: this._paint(U, 0.95, 0.75, puL) }); pu.position.z = -0.002; U.add(pu);
    { const geos = []; for (let rr = 0; rr < 6; rr++) for (let q = 0; q < 8; q++) { const k = new THREE.CylinderGeometry(0.006, 0.006, 0.012, 8); k.rotateX(Math.PI / 2); k.translate(0.0 + q * 0.05, 0.22 - rr * 0.06, 0.006); geos.push(k); } U.add(new THREE.Mesh(mergeSimple(geos), M.black)); }
    const desk = rbox(0.6, 0.035, 1.4, 0.01, M.wood); desk.position.set(-1.27, F + 0.74, -26.64); g.add(desk);
    const dfr = rbox(0.03, 0.72, 0.45, 0.01, M.console); dfr.position.set(-0.985, F + 0.37, -27.1); g.add(dfr);
    const map = rbox(0.4, 0.003, 0.5, 0.002, new THREE.MeshStandardMaterial({ color: 0xd9d4bf, roughness: 0.85 })); map.position.set(-1.3, F + 0.76, -26.5); map.rotation.y = -0.1; g.add(map);
    // radio operator: desk behind the navigator (P11): SPU panel (green face), HF control, clock, cabin altitude
    const fr2 = this._frame([-1.56, F + 1.13, -25.05], -0.06, Math.PI / 2);
    const A2 = this._anchor(fr2, 0, 0);
    const leg2 = [{ t: 'БОРТРАДИСТ', x: 0, y: 0.33, s: 0.014 }, { t: 'КВ  МИКРОН', x: -0.2, y: 0.25, s: 0.01 }, { t: 'УКВ 2', x: 0.2, y: 0.25, s: 0.01 }, { t: 'АТ  ЧТ', x: -0.2, y: 0.12, s: 0.0085 }];
    for (let i = 0; i < 8; i++) this.kn.add(A2, -0.32 + (i % 4) * 0.08, 0.06 - Math.floor(i / 4) * 0.1, 0.013, () => i * 0.9);
    this.G.windows.push({ gauge: { anchor: A2, r: 1 }, x: -0.2, y: 0.2, w: 0.16, h: 0.032, get: () => '0657.0', color: '#ff6a4a', last: null });
    this.G.windows.push({ gauge: { anchor: A2, r: 1 }, x: 0.2, y: 0.2, w: 0.16, h: 0.032, get: () => (this.sys.state.com2?.active ?? 0).toFixed(3), color: '#7dff8a', last: null });
    this._knob(A2, 0.32, 0.2, 'УКВ 2 — COM 2 frekansı (tekerlek: kHz, Shift: MHz)', (d) => { try { this.sys.adjust('com2.active', Math.abs(d) >= 10 ? Math.sign(d) : Math.sign(d) * 0.025); } catch { /* */ } }, { r: 0.012 });
    this._gauge(A2, 0.22, 0.05, 0.04, { name: 'clock2', needles: [{ get: () => { const d = new Date(); return ((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2; }, len: 0.55, w: 0.1, wrap: true, fast: true }, { get: () => (new Date().getMinutes() / 60) * Math.PI * 2, len: 0.85, w: 0.06, wrap: true, fast: true }],
      face: (gg) => { D.bg(gg); D.ticks(gg, (v) => (v / 60) * Math.PI * 2, 0, 55, 5, 0.8, 0.94, 0.04); D.nums(gg, (v) => (v / 12) * Math.PI * 2, [12, 3, 6, 9], 0.62, 0.2); } });
    const spu = rbox(0.18, 0.12, 0.02, 0.006, new THREE.MeshStandardMaterial({ color: 0x3f6b4c, roughness: 0.6 })); spu.position.set(0.0, -0.17, 0.005); A2.add(spu);
    this._denseNav(A, U, A2);
    const p2 = panel(0.85, 0.72, { color: COL.panel, legends: leg2, depth: 0.03, px: 1400, paint: this._paint(A2, 0.85, 0.72, leg2) }); p2.position.z = -0.002; A2.add(p2);
    const desk2 = rbox(0.55, 0.035, 0.85, 0.01, M.wood); desk2.position.set(-1.3, F + 0.74, -25.05); g.add(desk2);
    const tel = rbox(0.12, 0.04, 0.18, 0.01, M.black); tel.position.set(-1.25, F + 0.78, -24.9); g.add(tel);
  }

  // ------------------------------------------------------------------------------------------------- seats / yokes / pedals / curtains
  // crew seat: pedestal + rails, patterned cushions in a white / grey plastic shell (photo an225_03), armrests, headrest
  _seat(x, z, yaw, big = true) {
    const F = PIT.floor, M = this.M, g = this.group;
    const s = new THREE.Group(); s.position.set(x, F, z); s.rotation.y = yaw; g.add(s);
    const base = rbox(0.3, 0.3, 0.36, 0.03, M.steel); base.position.set(0, 0.15, 0); s.add(base);
    if (big) { for (const sx of [-1, 1]) { const rail = rbox(0.035, 0.03, 0.62, 0.006, M.metal); rail.position.set(sx * 0.2, 0.015, 0); s.add(rail); } }
    const pan = rbox(0.52, 0.06, 0.52, 0.02, M.shell); pan.position.set(0, 0.33, -0.02); s.add(pan);
    const cush = rbox(0.46, 0.1, 0.48, 0.045, M.seat); cush.position.set(0, 0.4, -0.03); s.add(cush);
    const bh = big ? 0.78 : 0.56;
    const bk = new THREE.Group(); bk.position.set(0, 0.4, 0.24); bk.rotation.x = -0.14; s.add(bk);
    const shell = rbox(0.52, bh, 0.07, 0.03, M.seat); shell.position.set(0, bh / 2 + 0.02, 0.05); bk.add(shell);
    for (const sx of [-1, 1]) { const ed = rbox(0.03, bh + 0.02, 0.09, 0.012, M.shell); ed.position.set(sx * 0.27, bh / 2 + 0.02, 0.03); bk.add(ed); }
    const pad = rbox(0.44, bh - 0.08, 0.09, 0.04, M.seat); pad.position.set(0, bh / 2 + 0.02, -0.02); bk.add(pad);
    for (const sx of [-1, 1]) { const bol = rbox(0.06, bh - 0.18, 0.11, 0.028, M.seat); bol.position.set(sx * 0.235, bh / 2 - 0.02, -0.03); bk.add(bol); }
    if (big) { const head = rbox(0.34, 0.2, 0.11, 0.045, M.seat); head.position.set(0, bh + 0.13, -0.01); bk.add(head); const hs = rbox(0.12, 0.08, 0.04, 0.01, M.shell); hs.position.set(0, bh + 0.02, 0.05); bk.add(hs); }
    for (const sx of [-1, 1]) {
      const arm = rbox(0.065, 0.055, 0.4, 0.025, M.seatDark); arm.position.set(sx * 0.3, 0.62, 0.02); s.add(arm);
      const post = rbox(0.03, 0.2, 0.03, 0.01, M.steel); post.position.set(sx * 0.3, 0.5, 0.16); s.add(post);
    }
    if (big) for (const sx of [-1, 1]) { const st = rbox(0.045, 0.62, 0.012, 0.004, M.cloth); st.position.set(sx * 0.12, bh / 2 + 0.05, -0.075); bk.add(st); }
    // sculpting: piping along the cushion / back pad edges, a lumbar roll, sewn channels across the back, the front
    // roll of the cushion; big seats get the white cloth headrest cover of Soviet flight decks and the height lever
    for (const sx of [-1, 1]) { const pp = rbox(0.012, 0.012, 0.46, 0.005, M.seatDark); pp.position.set(sx * 0.225, 0.452, -0.03); s.add(pp); }
    const roll = rbox(0.44, 0.07, 0.07, 0.03, M.seat); roll.position.set(0, 0.405, -0.25); s.add(roll);
    const lum = rbox(0.4, 0.1, 0.05, 0.025, M.seat); lum.position.set(0, 0.17, -0.075); bk.add(lum);
    for (let i = 1; i <= 3; i++) { const ch = rbox(0.4, 0.008, 0.008, 0.003, M.seatDark); ch.position.set(0, 0.24 + i * (bh - 0.3) / 4, -0.068); bk.add(ch); }
    if (big) {
      const cov = rbox(0.36, 0.13, 0.125, 0.04, M.ivory); cov.position.set(0, bh + 0.17, -0.012); bk.add(cov);
      const lev = rbox(0.012, 0.012, 0.14, 0.004, M.black); lev.position.set(0.29, 0.3, -0.18); lev.rotation.x = 0.3; s.add(lev);
      const knb = rbox(0.022, 0.022, 0.03, 0.01, M.black); knb.position.set(0.29, 0.28, -0.25); s.add(knb);
    }
    return s;
  }

  // pilots' seats (photo position: slid aft) + rudder pedals; local coordinates of the forward group
  _pilotSeats() {
    const F = PIT.floor, M = this.M, g = this.group;
    this._seat(-PIT.seatX, PIT.seatZ, -1.25); // captain's seat swivelled toward the aisle (photo an225_03)
    this._seat(PIT.seatX, PIT.seatZ, 0);
    // rudder pedals (orange-tan plates, P5)
    this.pedals = [];
    for (const xc of [-PIT.seatX, PIT.seatX]) for (const sx of [-1, 1]) {
      const p = this._pivot(g, [xc + sx * 0.12, F + 0.34, -28.8]);
      const arm = rbox(0.03, 0.26, 0.03, 0.01, M.steel); arm.position.set(0, -0.13, 0); p.add(arm);
      const pad = rbox(0.1, 0.16, 0.025, 0.012, M.pedal); pad.position.set(0, -0.2, 0.04); pad.rotation.x = -0.4; p.add(pad);
      this.pedals.push({ p, s: sx });
    }
  }

  // crew stations' swivel chairs + blue curtains along the side windows (photo an225_03: drawn aft over the side panes)
  _seats() {
    const M = this.M, g = this.group;
    this._seat(0.92, -26.45, -Math.PI / 2 + 0.5, false); // senior flight engineer (facing starboard, swivelled)
    this._seat(0.92, -24.95, -Math.PI / 2, false); // electrical engineer
    this._seat(-0.92, -26.45, Math.PI / 2 - 0.6, false); // navigator (facing port, swivelled)
    this._seat(-0.92, -25.05, Math.PI / 2, false); // radio operator
    for (const sx of [-1, 1]) {
      const z0 = -27.45, z1 = sx < 0 ? -28.35 : -28.3, len = z0 - z1, h = 1.72, geo = new THREE.PlaneGeometry(len, h, 64, 8), pp = geo.attributes.position;
      for (let i = 0; i < pp.count; i++) {
        const u = (pp.getX(i) + len / 2) / len, y = pp.getY(i), v = (y + h / 2) / h;
        // deep vertical pleats, a little fuller at the hem, the hem swinging inboard toward the aft end
        pp.setZ(i, Math.sin(u * Math.PI * 2 * 9.5) * 0.03 * (0.75 + 0.25 * (1 - v)) + Math.sin(u * 7.1 + y * 2.3) * 0.012 + (1 - v) * (1 - v) * 0.12 * u);
      }
      geo.computeVertexNormals();
      const cur = new THREE.Mesh(geo, M.curtain); cur.rotation.y = sx * Math.PI / 2; cur.position.set(sx * 1.0, 3.02 - h / 2, (z0 + z1) / 2); g.add(cur);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 1.7, 8), M.metal); rod.rotation.x = Math.PI / 2; rod.position.set(sx * 1.0, 3.03, -28.2); g.add(rod);
      // flexible map lamp on the window frame ahead of the curtain (photo, top corners)
      const lp = new THREE.Group(); lp.position.set(sx * 1.12, 2.86, -29.05); lp.rotation.set(0.5, sx * -0.6, 0); g.add(lp);
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.11, 14, 1, true), M.chrome); sh.rotation.x = Math.PI / 2; sh.position.z = 0.06; lp.add(sh);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8), M.black); neck.position.set(0, 0.06, -0.05); neck.rotation.x = 0.8; lp.add(neck);
    }
  }

  _yokes() {
    const F = PIT.floor, M = this.M, g = this.group;
    this.yokes = [];
    for (const xc of [-PIT.seatX, PIT.seatX]) {
      const col = this._pivot(g, [xc, F + 0.06, -28.5]);
      // grey column (P1, P5) rising from the floor, bent toward the pilot at the top
      const shaft = rbox(0.07, 0.6, 0.06, 0.025, M.yoke); shaft.position.set(0, 0.3, 0); col.add(shaft);
      const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.1, 14), M.rubber); boot.position.set(0, 0.04, 0); col.add(boot);
      const bend = rbox(0.065, 0.16, 0.06, 0.025, M.yoke); bend.rotation.x = 0.7; bend.position.set(0, 0.64, 0.05); col.add(bend);
      // W / U-shaped grey wheel with a black centre box (2003 fit, P1, P3)
      const wp = new THREE.Group(); wp.position.set(0, 0.7, 0.12); wp.rotation.x = -0.25; col.add(wp);
      const hub = rbox(0.13, 0.1, 0.055, 0.02, M.yokeDark); wp.add(hub);
      for (const sx of [-1, 1]) {
        const pts = [[0.05, -0.02], [0.13, -0.04], [0.18, 0.0], [0.19, 0.07], [0.175, 0.14]].map(([x, y]) => new THREE.Vector3(sx * x, y, 0));
        const horn = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.019, 8, false), M.yoke); wp.add(horn);
        const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.01, 8), M.red); btn.position.set(sx * 0.172, 0.15, 0.012); wp.add(btn);
        const tr = rbox(0.012, 0.02, 0.01, 0.003, M.black); tr.position.set(sx * 0.16, 0.12, -0.02); wp.add(tr);
      }
      const logo = new THREE.Mesh(new THREE.CircleGeometry(0.022, 18), new THREE.MeshStandardMaterial({ color: 0x8c8f90, roughness: 0.4, metalness: 0.6 })); logo.position.set(0, 0, 0.029); wp.add(logo);
      (this.pivots ||= []).push(wp); this.dyn.add(wp);
      this.yokes.push({ col, wp });
      this._hit(this._anchor(g, xc, F + 0.8, -28.32), 0, 0, [0.4, 0.22, 0.12], { label: () => (this.yokesHidden ? 'Штурвал — Lövye: göster' : 'Штурвал — Lövye: gizle (panele bakmak için)'), click: () => {
        this.yokesHidden = !this.yokesHidden;
        for (const y of this.yokes) y.col.visible = !this.yokesHidden;
        this._click();
      } }, 0);
    }
  }

  // ------------------------------------------------------------------------------------------------- pass 2: density
  // raised black frame around a CRT face (the screen sits proud of the recessed bezel)
  _crtFrame(a, x, y, w, h, t = 0.012) {
    const m = this.M.bezel;
    for (const [bx, by, bw, bh] of [[x, y + h / 2 + t / 2, w + 2 * t, t], [x, y - h / 2 - t / 2, w + 2 * t, t], [x - w / 2 - t / 2, y, t, h], [x + w / 2 + t / 2, y, t, h]]) {
      const b = rbox(bw, bh, 0.012, 0.003, m); b.position.set(bx, by, 0.004); a.add(b);
    }
  }

  // pilot slab: secondary gauges, second annunciator row, small switch / lamp clusters (photo an225_01 / _03)
  _densePilot(a, s, X, L) {
    const Dn = this.Dn, cap = s < 0, r = () => this._r || {};
    const marks = (a.userData.marks ||= []);
    // top annunciator row continues over the ADI / altimeter
    Dn.lamps(a, X(0.2), 0.298, 4, X(0.075), 0.07, 0.028, ['ТАНГАЖ\nВЕЛИК', 'ОТКАЗ\nПКП', 'ВЫСОТА\nПРИНЯТА', 'ГЛИССАДА'], ['amber', 'red', 'green', 'white'],
      (i) => (i === 3 ? !!r()[cap ? 'nav1' : 'nav2']?.gsValid : i === 2 ? this._altAlert : false));
    // second, smaller row under it (white / green advisory lamps)
    Dn.lamps(a, X(-0.28), 0.256, 4, X(0.072), 0.064, 0.024, LAMP_TXT.pilot.slice(cap ? 0 : 4), ['amber', 'white', 'green', 'amber']);
    marks.push({ type: 'box', x: X(0.025), y: 0.278, w: 0.9, h: 0.062, c: '#2a3a3c', lw: 0.0012 });
    // small gauges filling the gaps
    Dn.gauge(a, X(0.385), 0.212, 0.027, 2, (R) => (R.pressDiff ?? 0.55));
    Dn.gauge(a, X(-0.07), -0.235, 0.03, cap ? 6 : 5, (R) => ((R.adf?.relBearing ?? 90) % 360) / 360);
    Dn.gauge(a, X(0.025), -0.235, 0.03, 3, (R) => ((R.oat ?? 15) + 60) / 120);
    Dn.gauge(a, X(0.205), -0.245, 0.027, 4, () => 0.5 + clamp(this.fm.controls.trim || 0, -1, 1) * 0.4);
    Dn.gauge(a, X(0.385), -0.235, 0.03, 8);
    L('ДАВЛ. КАБ', 0.385, 0.25, 0.0062); L(cap ? 'АРК-22' : 'ДИСС', -0.07, -0.192, 0.0062); L('Т НАР.', 0.025, -0.192, 0.0062); L('КИСЛОРОД', 0.385, -0.192, 0.0062);
    // lamp + switch clusters in the gaps between the instrument rows
    Dn.lamps(a, X(-0.4), 0.045, 3, X(0.07), 0.05, 0.02, ['ПВД\nОБОГР', 'АВТОМАТ\nТРИМ', 'ДИР.\nГОТОВ'], 'green', (i) => (i === 0 ? !!this.sys.state.pitotHeat : i === 2 ? !!this.fdOn : false));
    Dn.switches(a, X(-0.2), 0.045, 2, X(0.06), { legend: a.userData.legends, label: (i) => ['ПКП', 'КУРС'][i] });
    Dn.switches(a, X(-0.02), 0.035, 3, X(0.04), { legend: a.userData.legends, label: (i) => ['МГВ', 'СВС', 'РВ'][i], pos: [true, true, false] });
    Dn.lamps(a, X(0.1), -0.29, 5, X(0.07), 0.06, 0.022, ['МАРКЕР\nДАЛЬН', 'МАРКЕР\nБЛИЖН', 'КУРС\nЗАХВАТ', 'ГЛИСС.\nЗАХВАТ', 'УХОД'], ['white', 'amber', 'green', 'green', 'white'],
      (i) => (i === 0 ? !!r().markers?.outer : i === 1 ? !!r().markers?.middle : i === 2 ? !!r()[cap ? 'nav1' : 'nav2']?.valid && this.sys.ap.lateral === 'APR' : false));
    // louvred hoods at the inboard edge + outboard (grilles seen all over the photo panels)
    this._grille(a, X(0.445), 0.1, 0.04, 0.1);
    this._grille(a, X(-0.43), -0.04, 0.05, 0.06);
    marks.push({ type: 'box', x: X(0.205), y: 0.015, w: 0.21, h: 0.44, c: '#2a3a3c', lw: 0.0012 }, { type: 'box', x: X(-0.245), y: -0.25, w: 0.24, h: 0.12, c: '#2a3a3c', lw: 0.0012 });
  }

  _denseCentre(a, L) {
    const Dn = this.Dn, marks = (a.userData.marks ||= []);
    const eng = (k, key, sc) => (R) => (+(R[key]?.[k < 3 ? 0 : 1]) || 0) * this.eng6[k].spool / sc;
    // left column: oil / hydraulic / vibration gauges, lamp column beside the CRT
    Dn.gauge(a, -0.31, -0.035, 0.03, 14, eng(0, 'oilTemp', 150));
    Dn.gauge(a, -0.31, -0.12, 0.03, 12, (R) => ((R.hydPress || 0) / 1500 * 0.75));
    Dn.gauge(a, -0.31, -0.205, 0.03, 15, eng(2, 'n1', 300));
    const n0 = this.lamps.items.length;
    Dn.lamps(a, -0.24, -0.165, 4, 0, 0.03, 0.018, ['РИ-65', 'ЗВУК', 'ТАБЛО', 'ЯРКО'], 'white');
    for (let i = 0; i < 4; i++) this.lamps.items[n0 + i].y -= i * 0.03;
    L('Т МАСЛА', -0.31, 0.0, 0.0062); L('Р ГИДР', -0.31, -0.085, 0.0062); L('ВИБР.', -0.31, -0.17, 0.0062);
    // right column: two more gauges + 3 x 2 caution lamps
    Dn.gauge(a, 0.3, -0.075, 0.03, 13, eng(3, 'n2', 110));
    Dn.gauge(a, 0.3, -0.16, 0.03, 9);
    Dn.lamps(a, 0.265, -0.215, 2, 0.07, 0.06, 0.022, LAMP_TXT.centre, ['amber', 'red']);
    Dn.lamps(a, 0.265, -0.245, 2, 0.07, 0.06, 0.022, LAMP_TXT.centre.slice(2), ['amber', 'white'], (i) => i === 1 && (+(this.sys.state.engine?.reverse || 0)) > 0.02);
    Dn.lamps(a, 0.265, -0.275, 2, 0.07, 0.06, 0.022, LAMP_TXT.centre.slice(4), ['green', 'amber']);
    L('n ВД', 0.3, -0.035, 0.0062); L('ТОПЛ. Р', 0.3, -0.12, 0.0062);
    // switch row between the profile instruments and the surface indicator
    Dn.switches(a, 0.06, -0.008, 4, 0.03, { legend: a.userData.legends, label: (i) => ['УПРТ', 'УТ', 'СИ', 'ПОДСВ'][i], pos: [true, true, true, false] });
    marks.push({ type: 'box', x: -0.31, y: -0.115, w: 0.1, h: 0.27, c: '#2a3a3c', lw: 0.0012 }, { type: 'box', x: 0.3, y: -0.17, w: 0.15, h: 0.29, c: '#2a3a3c', lw: 0.0012 });
    this._grille(a, -0.33, 0.235, 0.07, 0.04);
  }

  // glareshield coaming: lamp rows + grilles over each pilot panel, sun visors (photo an225_01)
  _denseGlare(top, zt) {
    const Dn = this.Dn, M = this.M;
    const fr = this._frame([0, top + 0.02, zt + 0.081], 0);
    for (const s of [-1, 1]) {
      Dn.lamps(fr, s * 0.82, 0.012, 4, s * 0.034, 0.03, 0.014, ['АП', 'АТ', 'ПОЖАР', 'ОПАСН'], ['amber', 'amber', 'red', 'red'], (i) => (i === 0 ? this.apDiscT > 0 : i === 3 ? !!this._masterWarn : false));
      Dn.lamps(fr, s * 0.82, -0.012, 4, s * 0.034, 0.03, 0.014, ['ШАССИ', 'ЗАКР', 'ИНТ', 'ТОРМ'], ['green', 'green', 'amber', 'amber'], (i) => (i === 0 ? (this.fm.gearPos ?? 1) > 0.98 : i === 1 ? (this.fm.flap || 0) > 0.05 : i === 2 ? (this.fm.controls.speedbrake || 0) > 0.05 : !!this.fm.controls.parkingBrake));
      this._grille(fr, s * 0.64, 0.0, 0.16, 0.04);
      this._grille(fr, s * 1.12, 0.0, 0.14, 0.04);
    }
    // sun visors: dark green tinted perspex on rails at the windscreen header, folded up
    const vm = new THREE.MeshStandardMaterial({ color: 0x0c1a12, roughness: 0.15, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
    vm.envMapIntensity = 0.5; vm.userData.noWorld = true;
    const geos = [];
    for (const s of [-1, 1]) { const gv = new THREE.BoxGeometry(0.42, 0.2, 0.004); gv.rotateX(-1.2); gv.translate(s * 0.62, 2.74, -29.0); geos.push(gv); }
    const v = new THREE.Mesh(mergeSimple(geos), vm); v.renderOrder = 2; this.group.add(v); this.dyn.add(v);
    for (const s of [-1, 1]) { const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 8), M.metal); rod.rotation.z = Math.PI / 2; rod.position.set(s * 0.62, 2.79, -28.93); this.group.add(rod); }
  }

  // pedestal: trim wheels on the sides, stop-cock gate, extra control boxes on the aft deck, breakers on the side faces
  _densePedestal(fwd, aft, leg2) {
    const Dn = this.Dn, M = this.M, P = PIT.pedestal, F = PIT.floor, g = this.group;
    for (const s of [-1, 1]) {
      // pitch-trim handwheel (black, white index)
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 32), M.black); w.rotation.z = Math.PI / 2; w.position.set(s * (P.w / 2 + 0.018), P.top - 0.06, -28.25); g.add(w);
      const idx = rbox(0.032, 0.012, 0.03, 0.002, M.ivory); idx.position.set(s * (P.w / 2 + 0.019), P.top + 0.045, -28.25); g.add(idx);
      for (let i = 0; i < 12; i++) { const an = i / 12 * Math.PI * 2, n = rbox(0.034, 0.008, 0.01, 0.002, M.dark); n.position.set(s * (P.w / 2 + 0.019), P.top - 0.06 + Math.cos(an) * 0.11, -28.25 + Math.sin(an) * 0.11); n.rotation.x = -an; g.add(n); }
      // side face: breaker field
      const sf = this._frame([s * (P.w / 2 + 0.001), F + 0.25, -27.95], 0, s * Math.PI / 2);
      Dn.breakers(sf, -0.15, 0.06, 3, 7, 0.05, 0.04);
    }
    // aft deck: second row of selectors + lamps + small toggles
    Dn.knobs(aft, -0.17, -0.165, 6, 0.065, 0.01);
    Dn.lamps(aft, -0.17, -0.2, 6, 0.065, 0.05, 0.018, ['АРК-1', 'АРК-2', 'СПУ', 'ДИСС', 'РСБН', 'СВЯЗЬ'], 'white');
    Dn.switches(aft, -0.2, 0.235, 4, 0.03, { pos: [true, false, true, false] });
    for (const [t, x] of [['АРК 1', -0.17], ['АРК 2', -0.105], ['СПУ', -0.04], ['ДИСС', 0.025], ['РСБН', 0.09], ['ГРОМК.', 0.155]]) leg2.push({ t, x, y: -0.14, s: 0.0058 });
    // forward quadrant: engine stop-cock gate (red levers, aft of the throttles)
    for (let k = 0; k < 6; k++) { const b = rbox(0.008, 0.035, 0.008, 0.002, M.red); b.position.set(-0.1 + k * 0.04, 0.0175, -0.12); fwd.add(b); }
  }

  // overhead: outer panels (breakers, guarded switches with red tags, lamps) + a bottom row on the centre panel
  _denseOverhead(A, leg) {
    const Dn = this.Dn;
    Dn.switches(A, -0.15, -0.135, 7, 0.05, { legend: leg, label: (i) => ['ОСВ.КАБ', 'ТАБЛО', 'ЗАТЕМН', 'КИСЛ', 'ВЕНТ', 'ОБОГР', 'СИГН'][i] });
    for (const sx of [-1, 1]) {
      const fr = this._frame([sx * 0.575, 3.11, -28.54], Math.PI / 3, -sx * 0.14, 0);
      const B = this._anchor(fr, 0, 0), l = [];
      l.push({ t: sx < 0 ? 'АЗС  ПИЛОТОВ' : 'АЗС  ПНК', x: 0, y: 0.2, s: 0.0085 });
      Dn.breakers(B, -0.12, 0.165, 4, 9, 0.03, 0.032, 0.0048);
      Dn.switches(B, -0.12, 0.02, 7, 0.04, { guard: (i) => i % 3 === 0, tags: (i) => i % 3 === 0, legend: l });
      Dn.lamps(B, -0.12, -0.05, 5, 0.06, 0.05, 0.02, LAMP_TXT.oh, ['amber', 'green', 'white', 'red', 'amber']);
      Dn.switches(B, -0.12, -0.11, 7, 0.04, { legend: l });
      Dn.knobs(B, -0.1, -0.17, 4, 0.065, 0.009);
      const p = panel(0.32, 0.46, { color: COL.panel, legends: l, depth: 0.02, px: 1700, paint: this._paint(B, 0.32, 0.46, l) }); B.add(p);
    }
  }

  // engineer: fill the empty lower areas of both panels (gauge rows, switch rows with guards + red tags, lamps)
  _denseEngineer(A, U, leg, legU) {
    const Dn = this.Dn;
    Dn.switches(U, -0.45, -0.17, 12, 0.05, { guard: (i) => i % 4 === 0, tags: (i) => i % 2 === 0, legend: legU, label: (i) => `К${i + 1}` });
    Dn.lamps(U, -0.45, -0.207, 12, 0.05, 0.042, 0.018, LAMP_TXT.eng, ['amber', 'green']);
    Dn.switches(U, 0.25, -0.22, 13, 0.05, { tags: (i) => i % 3 === 1, guard: (i) => i % 3 === 1 });
    for (let i = 0; i < 9; i++) Dn.gauge(U, 0.05 + i * 0.1, -0.3, 0.03, 4 + i);
    Dn.gauge(U, 0.88, 0.27, 0.035, 11); Dn.gauge(U, 0.88, 0.17, 0.035, 10);
    Dn.knobs(U, -0.38, -0.255, 5, 0.06, 0.01);
    for (let k = 0; k < 6; k++) {
      const x = -0.05 + k * 0.064;
      Dn.gauge(A, x, -0.2, 0.027, 14, (R) => (+(R.oilTemp?.[k < 3 ? 0 : 1]) || 15) / 150 * Math.min(1, this.eng6[k].spool + 0.2));
      Dn.gauge(A, x, -0.275, 0.027, 15, () => (this.eng6[k].spool > 0.5 ? 0.25 + 0.04 * Math.sin(k * 2.3) : 0));
      leg.push({ t: String(k + 1), x, y: -0.157, s: 0.0075 });
    }
    leg.push({ t: 'Т МАСЛА', x: -0.11, y: -0.2, s: 0.006, a: 'right' }, { t: 'ВИБРАЦИЯ', x: -0.11, y: -0.275, s: 0.006, a: 'right' });
    for (let i = 0; i < 4; i++) Dn.gauge(A, 0.62 + (i % 2) * 0.1, -0.2 - Math.floor(i / 2) * 0.085, 0.032, 6 + i);
    Dn.switches(A, 0.36, -0.165, 6, 0.04, { legend: leg, label: (i) => ['ТС-1', 'ТС-2', 'ДРЕН', 'ПОДОГР', 'ЗАМЕР', 'ЦЕНТР'][i] });
    const n0 = this.lamps.items.length;
    Dn.lamps(A, 0.82, 0.2, 3, 0, 0.06, 0.022, ['РАСХОД\nБАК', 'ОСТАТОК\n20 т', 'ДАВЛ.\nТОПЛ'], ['amber', 'red', 'amber']);
    for (let i = 0; i < 3; i++) this.lamps.items[n0 + i].y -= i * 0.032;
    Dn.gauge(A, 0.85, 0.02, 0.035, 5); Dn.gauge(A, 0.85, -0.07, 0.035, 9);
    this._grille(A, 0.86, -0.3, 0.12, 0.06);
  }

  // navigator / radio operator: busier faces
  _denseNav(A, U, A2) {
    const Dn = this.Dn;
    Dn.lamps(A, -0.36, -0.12, 4, 0.035, 0.03, 0.018, ['ГОТОВ', 'ОТКАЗ', 'КОРР', 'ИСПР'], ['green', 'red', 'amber', 'white']);
    Dn.switches(A, 0.15, -0.06, 6, 0.04);
    Dn.switches(A, 0.15, -0.14, 6, 0.04, { guard: (i) => i === 0 });
    for (let i = 0; i < 4; i++) Dn.gauge(A, -0.12 + i * 0.09, -0.24, 0.032, 5 + i);
    Dn.gauge(A, 0.38, -0.06, 0.035, 6); Dn.gauge(A, 0.38, -0.16, 0.035, 10);
    Dn.switches(U, -0.38, 0.15, 6, 0.04, { tags: (i) => i === 2 });
    Dn.lamps(U, -0.38, 0.09, 6, 0.04, 0.034, 0.016, LAMP_TXT.oh, 'green');
    Dn.switches(A2, -0.32, -0.1, 8, 0.04);
    Dn.lamps(A2, -0.32, -0.15, 8, 0.04, 0.034, 0.016, ['ПРД', 'ПРМ', 'ТЛГ', 'ТЛФ'], ['red', 'green', 'white', 'amber']);
    Dn.gauge(A2, 0.35, 0.05, 0.035, 7);
  }

  // ------------------------------------------------------------------------------------------------- local systems
  _syncFuel() {
    for (let s = 0; s < 2; s++) {
      const open = this.eng6.slice(s * 3, s * 3 + 3).some((e) => e.cock);
      try { this.sys.set(`engine${s + 1}.fuel`, open); } catch { /* */ }
    }
  }
  _syncGens() {
    try { this.sys.set('electrical.gen1', this.gens.slice(0, 3).some(Boolean)); this.sys.set('electrical.gen2', this.gens.slice(3).some(Boolean)); } catch { /* */ }
  }
  _genOn(k) { return this.gens[k] && this.eng6[k].spool > 0.85; }
  _startLit(k) { const e = this.eng6[k]; return e.started && e.spool < 0.9 && performance.now() / 1000 - e.startT < 60; }

  _startEngine(k) {
    const e = this.eng6[k], sd = k < 3 ? 0 : 1, se = this.sys.eng?.[sd];
    const st = this.sys.state;
    if (!st.electrical?.battery) { this.msg = 'Marş için batarya (АККУМУЛЯТОРЫ) gerekli'; return; }
    const sideRun = !!se?.running;
    if (!(this.apu.run > 0.99 && this.apu.bleed) && !sideRun && !this.eng6.some((x) => x.spool > 0.9)) { this.msg = 'Marş havası yok: APU (ВСУ) çalıştır ve ОТБОР aç'; return; }
    e.started = true; e.startT = performance.now() / 1000;
    // the side's simulated engine spools up with the first start on that side
    if (!sideRun && !se?.starter) { try { this.sys.press(`engine${sd + 1}.start`); } catch { /* */ } }
  }

  _atToggle() { this.at.on = !this.at.on; this.at.i = 0; }

  _vsMode() {
    const ap = this.sys.ap;
    if (!ap.on) this.sys.press('ap.AP');
    if (ap.vertical === 'ALT') this.sys.press('ap.ALT');
    this.vsMode = true;
    this.absu.vs = clamp(Math.round(((this._r?.vsi || 0) * 0.00508) * 2) / 2, -7.5, 7.5);
    this.sys.set('ap.vsTarget', this.absu.vs / 0.00508);
    ap.armAlt = true;
  }

  // ------------------------------------------------------------------------------------------------- per frame
  update(dt, r, inside) {
    this.inside = inside;
    this._r = r;
    if (!r || !this.G?.needleSets) return;
    const st = this.sys.state, fm = this.fm, ap = this.sys.ap;
    // first frame of a running start (ready / air): engines already turning, cocks open, gens on
    if (!this._init) {
      this._init = true;
      const run = [0, 1].map((s) => !!this.sys.eng?.[s]?.running);
      this.eng6.forEach((e, k) => { if (run[k < 3 ? 0 : 1]) { e.cock = true; e.started = true; e.spool = 1; } });
      if (run[0] || run[1]) { this.gens = this.gens.map((_, k) => run[k < 3 ? 0 : 1] || !!st.electrical?.[`gen${k < 3 ? 1 : 2}`]); this.apu.run = 0; }
    }
    // keep the stop-cocks / gens in step with external changes (keys, reset)
    for (let s = 0; s < 2; s++) {
      const fuel = !!st[`engine${s + 1}`]?.fuel, grp = this.eng6.slice(s * 3, s * 3 + 3);
      if (!fuel && grp.some((e) => e.cock)) grp.forEach((e) => { e.cock = false; });
      if (fuel && !grp.some((e) => e.cock)) grp.forEach((e) => { e.cock = true; e.started = e.started || !!this.sys.eng?.[s]?.running; });
    }
    // APU: 25 s start on battery
    if (this.apu.starting) { this.apu.run = Math.min(1, this.apu.run + dt / 25); if (this.apu.run >= 1) this.apu.starting = false; }
    if (!this.apu.master || !st.electrical?.battery) { this.apu.run = Math.max(0, this.apu.run - dt / 10); this.apu.starting = false; }
    // per-engine spool: follows the side engine once that engine was started and its cock is open
    for (let k = 0; k < 6; k++) {
      const e = this.eng6[k], se = this.sys.eng?.[k < 3 ? 0 : 1];
      const sideN2 = (se?.n2 || 0) / 100;
      const want = e.cock && e.started ? Math.min(1, sideN2 / 0.5) : 0;
      e.spool = approach(e.spool, want, dt * (want > e.spool ? 0.06 : 0.12));
      if (!e.cock) e.started = e.started && e.spool > 0.02;
    }
    // ABSU in step with the autopilot targets (keys / AP window may change them)
    if (st.ap) {
      if (Math.abs(st.ap.hdgBug - this.absu.hdg) > 0.5) this.absu.hdg = wrap360(st.ap.hdgBug);
      const altM = Math.round((st.ap.altTarget * M_FT) / 50) * 50;
      if (Math.abs(altM - this.absu.altM) > 30) this.absu.altM = altM;
    }
    if (!ap.on) this.vsMode = false;
    if (ap.on && ap.vertical === 'ALT') this.vsMode = false;
    if (this._apWas && !ap.on) this.apDiscT = 4;
    this._apWas = ap.on;
    this.apDiscT = Math.max(0, (this.apDiscT || 0) - dt);
    // A/T: hold the ABSU speed (km/h IAS)
    if (this.at.on && dt > 0) {
      const tgtKt = this.at.mode === 'MACH' ? (r.ias || 0) + ((this.at.mach || 0.7) - (r.mach || 0)) * 650 : this.absu.spd / KMH, err = tgtKt - (r.ias || 0);
      this.at.i = clamp(this.at.i + err * dt * 0.004, -0.4, 0.4);
      const accel = this._lastIas != null ? ((r.ias || 0) - this._lastIas) / dt : 0;
      let tgt = clamp(0.6 + err * 0.03 - accel * 0.15 + this.at.i, 0.05, 1);
      tgt = approach(st.engine.throttle || 0, tgt, dt * 0.2);
      if (fm.onGround && (r.ias || 0) < 60) this.at.on = false;
      else this.sys.set('engine.throttle', tgt);
    }
    this._lastIas = r.ias || 0;
    // engine failure (an engine not turning while another runs), GPWS (СРППЗ)
    const anyRun = this.eng6.some((e) => e.spool > 0.9);
    this._engOut = this.eng6.map((e) => !!r.powered && anyRun && e.spool < 0.5);
    this._engFail = this._engOut.some(Boolean);
    this._gpws = this.taws !== false && !fm.onGround && (r.agl ?? 9999) < 1500 && ((r.vsi || 0) < -2500 || ((r.agl ?? 9999) < 500 && (fm.controls.gear ?? 1) < 0.5));
    // altitude alert (300 m before the ABSU altitude)
    const dAlt = Math.abs((r.altitude || 0) * M_FT - this.absu.altM);
    this._altAlert = !fm.onGround && dAlt < 300 && dAlt > 60;
    // master warning / caution
    const A = r.annunciators || {};
    const warn = !!(A.masterWarning || r.overspeed || r.stickShaker), caut = !!A.masterCaution;
    if (!warn) this.warnAck = false;
    if (!caut) this.cautAck = false;
    this._masterWarn = warn; this._masterCaut = caut;
    // flight director command
    this.fdCmd = { pitch: ap.on ? clamp(((st.ap?.vsTarget || 0) - (r.vsi || 0)) / 500, -6, 6) : clamp(-(r.pitch || 0) / 3, -6, 6) * 0, roll: ap.on && ap.lateral === 'HDG' ? clamp((((st.ap.hdgBug - (r.heading || 0) + 540) % 360) - 180) * 0.5 - (r.bank || 0), -12, 12) : 0 };
    if (this._lampT > 0 && (this._lampT -= dt) <= 0) this.lampTest = false;
    if (this._trimT > 0 && (this._trimT -= dt) <= 0) this._trimDir = 0;
    // logo light on the fins
    if (this.ac._logoLit) this.ac._logoLit.value = this.logoLt && this.world?.isNight && r.powered ? 0.6 : 0;
    if (!inside) return;
    // ---- visuals (only while inside) ----
    const pw = !!r.powered;
    this._nightK = approach(this._nightK ?? 0, this.world?.isNight ? 1 : 0, dt * 0.5);
    const nk = this._nightK, lit = pw && this.panelLt;
    this.G.setNight(lit ? Math.max(nk, 0.15) : 0);
    for (const m of this.G.adiMats || []) m.emissiveIntensity = (lit ? Math.max(nk, 0.15) : 0) * 0.5;
    if (!this._legendMats) { this._legendMats = []; this.group.traverse((o) => { if (o.isMesh && o.material?.userData?.panelLit && o.material.emissiveMap && !this._legendMats.includes(o.material)) this._legendMats.push(o.material); }); }
    for (const m of this._legendMats) m.emissiveIntensity = lit ? 1.1 * nk : 0;
    for (let i = 0; i < this.floods.length; i++) this.floods[i].intensity = pw && this.floodLt ? (i < 3 ? 0.9 : 1.0) * (0.08 + 0.92 * nk) : 0;
    this.dome.intensity = pw && this.domeLt ? 1.6 : 0;
    if (this.domeMat) this.domeMat.emissiveIntensity = pw && this.domeLt ? 1.2 : 0;
    this.lamps.mat.emissiveIntensity = this.dimLamps || nk > 0.5 ? 0.7 : 1.6;
    this.lamps.update(pw, this.lampTest, lit && nk > 0.3);
    this.G.update(dt, r);
    this.fgDeck?.update(dt, r);
    this.sw.update(dt);
    this.kn.update();
    // CRTs ~8 Hz (before the animations, so a failing getter cannot blank the screens)
    this._crtT = (this._crtT || 0) + dt;
    if (this._crtT > 0.12 && this.screens) {
      this._crtT = 0;
      for (const s of this.screens) { try { s.draw(s.g, s.c.width, s.c.height); } catch (e) { if (!this._crtErr) { this._crtErr = 1; console.log('AN225 CRT draw error ' + e.message); } } s.t.needsUpdate = true; s.mat.color.setScalar(r.avionicsPowered || r.powered ? 0.85 : 0.2); }
    }
    for (const a of this.anims) { try { a(); } catch (e) { if (!this._animErr) { this._animErr = 1; console.log('AN225 anim error ' + e.message); } } }
    const thr = st.engine?.throttle ?? 0, rev = +(st.engine?.reverse || 0);
    for (const L of this.thrLevers) L.piv.rotation.x = 0.28 - thr * 0.8;
    for (const rp of this.revLevers || []) rp.rotation.x = rev > 0.02 ? 0.4 + 0.6 * rev : -0.2;
    // yokes: column pitch (floor pivot) + wheel roll; pedals with the rudder; tiller with the nosewheel
    const s = fm.surf || {};
    for (const y of this.yokes) {
      const el = clamp(s.elevator || 0, -1, 1);
      y.col.rotation.x = -el * (el > 0 ? 12 : 9) * DEG;
      y.wp.rotation.z = -clamp(s.aileron || 0, -1, 1) * 75 * DEG;
    }
    for (const p of this.pedals) p.p.position.z = -28.85 - p.s * clamp(s.rudder || 0, -1, 1) * 0.05;
    if (this.tiller) this.tiller.rotation.y = -(fm._steer || 0) * 2;
  }

  // ------------------------------------------------------------------------------------------------- pointer
  _pick(ray) {
    const vis = this.hits.filter((h) => !this.yokesHidden || !h.userData.yokeOnly);
    const h = ray.intersectObjects(vis, false)[0];
    if (!h) return null;
    return { mesh: h.object, ctl: h.object.userData.ctl, local: h.object.worldToLocal(h.point.clone()) };
  }

  pointer(type, raycaster, e = {}) {
    const none = { consumed: false, cursor: '', label: '' };
    if (!this.inside || !this.hits.length) return none;
    const lbl = (ctl) => (typeof ctl.label === 'function' ? ctl.label() : ctl.label || '');
    const res = (ctl) => ({ consumed: true, cursor: ctl.cursor || 'pointer', label: lbl(ctl) + (this.msg ? ` — ${this.msg}` : '') });
    if (type === 'move') {
      if (this.drag) {
        const dy = (e.clientY ?? 0) - this.drag.y;
        this.drag.y = e.clientY ?? 0;
        if (this.drag.ctl.drag) { this.drag.acc += dy; const stp = Math.trunc(this.drag.acc / (this.drag.ctl.cursor === 'ew-resize' ? 8 : 1)); if (stp) { this.drag.ctl.drag(this.drag.ctl.cursor === 'ew-resize' ? stp : this.drag.acc); this.drag.acc = 0; } }
        return res(this.drag.ctl);
      }
      const h = this._pick(raycaster);
      this._box(this.highlight, h?.mesh);
      if (!h) this.msg = '';
      return h ? res(h.ctl) : none;
    }
    if (type === 'down') {
      const h = this._pick(raycaster);
      if (!h) return none;
      this.msg = '';
      h.ctl.click?.({ x: h.local.x, y: h.local.y }, e);
      this.drag = { ctl: h.ctl, y: e.clientY ?? 0, acc: 0 };
      return res(h.ctl);
    }
    if (type === 'up') {
      const ctl = this.drag?.ctl;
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

const P_TOP = PIT.panel.h / 2;
