// Boeing 737-800 flight deck (assets/models/b737pit.glb, Sketchfab "Boeing 737-800 Cockpit" by hakai315,
// CC-BY-4.0): the nose section with the full flight deck, placed in the body frame of B737Aircraft.
// Pit model space: Y up, nose +Z, ~1/1.85 scale -> body = (-px s, py s + OY, -pz s + OZ).
//
// On top of the model: live displays (b737Displays.js), clickable / draggable controls (MCP, glareshield, gear,
// autobrake, thrust / speedbrake / flap / start levers, parking brake, overhead lights, engine start, battery,
// generators, fuel), moving yokes / levers / switches, and the MCP logic: A/T (SPD / N1), LVL CHG / V/S / ALT HLD /
// HDG SEL / VOR LOC / APP on top of the shared KAP 140 autopilot (sys.ap), plus autobrake.
// Same interface as the Learjet cockpit: load(progress), update(dt, r, inside), pointer(type, ray, e), guide(prefix).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { batchStatic } from '../../f22/lod.js';
import { B737Displays } from './b737Displays.js';
import { B737Look } from './b737Look.js';
import { autoControls } from './b737Auto.js';

const PIT_URL = new URL('../../../assets/models/b737pit.glb', import.meta.url).href;
export const PIT = { s: 1.85, oy: -3.11, oz: -13.91 };
const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((Math.round(a) % 360) + 360) % 360;
const approach = (x, t, d) => (x < t ? Math.min(t, x + d) : Math.max(t, x - d));
const KT = 1.943844;

export class B737Cockpit {
  constructor({ ac, sys, fm, world, renderer }) {
    Object.assign(this, { ac, sys, fm, world, renderer });
    this.group = new THREE.Group();
    this.group.name = 'b737-pit';
    this.hits = [];
    this.inside = false;
    this.anims = [];
    // MCP / A/T / FD state
    this.mcp = { spd: 250, hdg: 0, alt: 10000, vs: 0, mach: false };
    this.at = { arm: false, on: false, mode: '', n1Tgt: 95, i: 0 };
    this.fd = [true, true];
    this.vsMode = false;
    this.flch = false;
    this.autobrake = 0; // 0 OFF, 1..3, 4 MAX, -1 RTO
    this.sbArmed = false;
    this.ndRange = [20, 20];
    this.posLights = 0; // 0 off, 1 steady, 2 strobe & steady
    this.toFlaps = 5;
    this.pax = 0;
    this.dest = null;
  }

  async load(progress = () => {}) {
    progress(0.05, '737 kokpiti yükleniyor…');
    const gltf = await new GLTFLoader().loadAsync(PIT_URL, (e) => e.total && progress(0.05 + (0.8 * e.loaded) / e.total, '737 kokpiti yükleniyor…'));
    const m = (this.model = gltf.scene);
    m.updateMatrixWorld(true);
    const drop = [], box = new THREE.Box3();
    m.traverse((o) => { if (o.isMesh) { box.setFromObject(o); if (box.max.x > 3 || box.min.z < -3) drop.push(o); } });
    for (const o of drop) o.parent.remove(o);
    m.scale.setScalar(PIT.s);
    m.rotation.y = Math.PI;
    m.position.set(0, PIT.oy, PIT.oz);
    // MSFS-style restyle: Boeing grey, anti-glare black, chrome bats, lens annunciators, micro-surface
    this.look = new B737Look().restyle(m);
    const SHADOW = new Set(['lining', 'glare', 'panel', 'panelDark', 'seat', 'column', 'black', 'trim']);
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = SHADOW.has(o.material?.userData?.role);
      o.receiveShadow = true;
      for (const mat of [].concat(o.material)) this.world?.setupMaterial?.(mat);
    });
    this.group.add(m);
    this.ac.root.add(this.group);
    this.ac.root.updateMatrixWorld(true);
    progress(0.88, 'Kokpit kontrolleri…');
    this._index();
    this._build();
    // panel module fasteners (one instanced draw call)
    try { this.dzusN = this.look.fasteners(this.meshes.filter((x) => !x.taken && x.o.visible && x.o.parent), this.group, new THREE.Vector3(0, 0.72, -14.9)); } catch (e) { console.warn('737 fasteners', e); }
    // everything that never moves: merged per material (2300 meshes -> ~100 draw calls)
    try { this.batch = batchStatic(m); } catch (e) { console.warn('737 pit batching skipped', e); }
    this.displays = new B737Displays({ parent: this.group, world: this.world, fm: this.fm, sys: this.sys, ctl: this });
    this.look.glass(this.group, this.displays.screens);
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

  setVisible(v) { this.group.visible = !!v; }

  // ---------------------------------------------------------------------------------------- model parts
  _index() {
    this.meshes = [];
    const b = new THREE.Box3(), c = new THREE.Vector3();
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      b.setFromObject(o);
      this.meshes.push({ o, c: b.getCenter(c).clone(), s: b.getSize(new THREE.Vector3()) });
    });
  }

  // meshes whose centre lies in the box centre +- half (body metres), not bigger than maxSize
  _grab(center, half, maxSize = 0.5) {
    const out = [];
    for (const m of this.meshes) {
      if (m.taken) continue;
      if (Math.abs(m.c.x - center[0]) > half[0] || Math.abs(m.c.y - center[1]) > half[1] || Math.abs(m.c.z - center[2]) > half[2]) continue;
      if (Math.max(m.s.x, m.s.y, m.s.z) > maxSize) continue;
      m.taken = true;
      out.push(m.o);
    }
    return out;
  }

  // pivot group at a body-metre point (group frame), parented under parent (the point is NOT in parent's frame)
  _pivot(point, meshes, parent = this.group) {
    const p = new THREE.Group();
    p.position.set(...point);
    this.group.add(p);
    p.updateMatrixWorld(true);
    if (parent !== this.group) { parent.updateMatrixWorld(true); parent.attach(p); p.updateMatrixWorld(true); }
    for (const o of meshes) p.attach(o);
    return p;
  }

  // invisible hit zone (unit box) at a body position
  _hit(pos, size, ctl) {
    const me = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
    me.position.set(...pos);
    me.scale.set(...size);
    me.updateMatrix();
    me.userData.ctl = ctl;
    this.group.add(me);
    this.hits.push(me);
    return me;
  }

  // a 2-position toggle switch: the bat at pos tilts ±24° about body x
  _toggle(pos, label, get, set, { guide, grab = 0.012, axis = 'x', size = [0.03, 0.04, 0.04] } = {}) {
    const meshes = this._grab(pos, [grab, grab * 1.6, grab * 1.6], 0.06);
    const piv = meshes.length ? this._pivot([pos[0], pos[1] - 0.004, pos[2] - 0.006], meshes) : null;
    const ctl = { label: () => `${label}: ${get() ? 'ON' : 'OFF'}`, guide, get, click: () => { set(!get()); this._click(); } };
    this._hit(pos, size, ctl);
    if (piv) this.anims.push(() => { piv.rotation[axis] = get() ? -0.42 : 0.18; });
    return ctl;
  }

  _button(pos, label, click, { guide, size = [0.02, 0.022, 0.02], lit } = {}) {
    const ctl = { label, guide, click: () => { click(); this._click(); } };
    this._hit(pos, size, ctl);
    if (lit) {
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(size[0] * 0.8, 0.004), new THREE.MeshBasicMaterial({ color: 0x40ff60, toneMapped: false }));
      lamp.position.set(pos[0], pos[1] - size[1] * 0.3, pos[2] + 0.003);
      this.group.add(lamp);
      this.anims.push(() => { lamp.visible = !!lit() && !!this._powered; });
    }
    return ctl;
  }

  _knob(pos, label, step, { guide, click, size = [0.03, 0.03, 0.035] } = {}) {
    const meshes = this._grab(pos, [0.014, 0.014, 0.02], 0.04);
    const piv = meshes.length ? this._pivot(pos, meshes) : null;
    let ang = 0;
    const ctl = {
      label, guide, cursor: 'ew-resize',
      wheel: (d, e) => { step(d * (e?.shiftKey ? 10 : 1)); ang += d * 0.2; if (piv) piv.rotation.z = ang; },
      click: (p, e) => { if (click) click(p, e); else { step(p.x > 0 ? 1 : -1); ang += (p.x > 0 ? 1 : -1) * 0.2; if (piv) piv.rotation.z = ang; } this._click(); },
      drag: (dy) => { if (Math.abs(dy) > 0) { step(dy < 0 ? 1 : -1); ang += dy < 0 ? 0.2 : -0.2; if (piv) piv.rotation.z = ang; } },
    };
    this._hit(pos, size, ctl);
    return ctl;
  }

  _click() { this.clicked = (this.clicked || 0) + 1; }

  // ---------------------------------------------------------------------------------------- controls
  _build() {
    const sys = this.sys, fm = this.fm, c = fm.controls;
    // sys.reset() replaces sys.state → always read it fresh
    const S = () => sys.state;
    const set = (p, v) => { try { sys.set(p, v); } catch (e) { void e; } };
    const press = (p) => { try { sys.press(p); } catch (e) { void e; } };
    const ap = () => sys.ap;
    const mcp = this.mcp;
    // ---- MCP ----
    this._knob([-0.235, 0.676, -16.546], 'COURSE 1 (sol)', (d) => set('nav1.obs', wrap360((S().nav1?.obs || 0) + d)), { guide: 'Course 1' });
    this._knob([0.201, 0.678, -16.546], 'COURSE 2 (sağ)', (d) => set('nav2.obs', wrap360((S().nav2?.obs || 0) + d)));
    this._toggle([-0.211, 0.645, -16.558], 'F/D (kaptan)', () => this.fd[0], (v) => { this.fd[0] = v; });
    this._toggle([0.177, 0.645, -16.558], 'F/D (yardımcı)', () => this.fd[1], (v) => { this.fd[1] = v; });
    this._toggle([-0.184, 0.690, -16.558], 'A/T ARM', () => this.at.arm, (v) => { this.at.arm = v; if (!v) this.at.on = false; }, { guide: 'A/T arm' });
    this._button([-0.184, 0.656, -16.557], 'N1 (A/T tırmanış gücü)', () => this._atMode('N1'), { lit: () => this.at.on && this.at.mode === 'N1' });
    this._button([-0.162, 0.654, -16.557], 'SPEED (A/T hız)', () => this._atMode('SPD'), { lit: () => this.at.on && this.at.mode === 'SPD', guide: 'A/T speed' });
    this._knob([-0.129, 0.668, -16.546], 'IAS/MACH (tekerlek: ±1 kt, Shift ±10)', (d) => { mcp.spd = clamp(mcp.spd + d, 100, 340); }, { guide: 'MCP speed' });
    this._button([-0.093, 0.714, -16.557], 'VNAV (LVL CHG gibi)', () => this._flch(), { lit: () => this.flch });
    this._button([-0.094, 0.654, -16.557], 'LVL CHG (seçili irtifaya tırman / alçal)', () => this._flch(), { lit: () => this.flch, guide: 'LVL CHG' });
    this._knob([-0.057, 0.678, -16.546], 'HEADING (tekerlek: ±1°, Shift ±10)', (d) => { mcp.hdg = wrap360(mcp.hdg + d); set('ap.hdgBug', mcp.hdg); }, { guide: 'MCP heading' });
    this._button([-0.058, 0.654, -16.557], 'HDG SEL', () => { if (!ap().on) press('ap.AP'); if (ap().lateral !== 'HDG') press('ap.HDG'); }, { lit: () => ap().on && ap().lateral === 'HDG', guide: 'HDG SEL' });
    this._button([-0.023, 0.714, -16.557], 'LNAV (rota: varış havalimanı)', () => this._lnav(), { lit: () => this.lnav && ap().on });
    this._button([-0.023, 0.684, -16.557], 'VOR LOC', () => { this.lnav = false; press('ap.NAV'); }, { lit: () => ap().on && (ap().lateral === 'NAV' || ap().armLat === 'NAV') });
    this._button([-0.023, 0.656, -16.557], 'APP (ILS: LOC + G/S)', () => { this.lnav = false; press('ap.APR'); }, { lit: () => ap().on && (ap().lateral === 'APR' || ap().armLat === 'APR'), guide: 'APP' });
    this._knob([0.018, 0.678, -16.546], 'ALTITUDE (tekerlek: ±100 ft, Shift ±1000)', (d) => { mcp.alt = clamp(mcp.alt + d * 100, 0, 41000); set('ap.altTarget', mcp.alt); }, { guide: 'MCP altitude' });
    this._button([0.016, 0.653, -16.557], 'ALT HLD', () => { if (!ap().on) return; this.flch = false; this.vsMode = false; if (ap().vertical !== 'ALT') press('ap.ALT'); }, { lit: () => ap().on && ap().vertical === 'ALT' });
    this._button([0.044, 0.653, -16.557], 'V/S', () => this._vsMode(), { lit: () => this.vsMode && ap().on });
    this._knob([0.078, 0.664, -16.556], 'V/S tekerleği (±100 fpm)', (d) => { if (!this.vsMode) this._vsMode(); mcp.vs = clamp(mcp.vs + d * 100, -1500, 1500); set('ap.vsTarget', mcp.vs); }, { size: [0.02, 0.07, 0.04] });
    const cmd = (b) => () => { if (ap().on) press('ap.DISC'); else { press('ap.AP'); this.cmd = b; } };
    this._button([0.127, 0.705, -16.557], 'CMD A (otopilot)', cmd('A'), { lit: () => ap().on && this.cmd === 'A', guide: 'CMD A' });
    this._button([0.156, 0.705, -16.557], 'CMD B (otopilot)', cmd('B'), { lit: () => ap().on && this.cmd === 'B' });
    this._button([0.127, 0.678, -16.557], 'CWS A', cmd('A'));
    this._button([0.156, 0.678, -16.557], 'CWS B', cmd('B'));
    this._button([0.142, 0.639, -16.56], 'A/P DISENGAGE', () => press('ap.DISC'), { size: [0.06, 0.012, 0.02] });
    // ---- glareshield / panel ----
    this._button([-0.478, 0.675, -16.543], 'MASTER CAUTION (sıfırla)', () => { this.cautionAck = true; });
    this._button([0.40, 0.675, -16.543], 'MASTER CAUTION (sıfırla)', () => { this.cautionAck = true; });
    {
      // landing gear lever: pull out and move UP / DOWN
      const meshes = this._grab([0.139, 0.37, -16.55], [0.02, 0.06, 0.05], 0.12);
      const piv = meshes.length ? this._pivot([0.139, 0.40, -16.6], meshes) : null;
      const down = () => (c.gear ?? 1) >= 0.5;
      this._hit([0.14, 0.36, -16.53], [0.04, 0.09, 0.06], { label: () => `İniş takımı kolu: ${down() ? 'DOWN' : 'UP'}`, guide: 'Gear lever', click: () => {
        if (fm.onGround && down()) return; // squat switch lock
        const v = !down(); c.gear = v ? 1 : 0; set('gear.handle', v ? 'DOWN' : 'UP'); this._click();
      } });
      if (piv) this.anims.push(() => { piv.rotation.x = down() ? 0 : -0.45; });
    }
    {
      const meshes = this._grab([0.005, 0.537, -16.599], [0.02, 0.02, 0.02], 0.05);
      const piv = meshes.length ? this._pivot([0.005, 0.537, -16.599], meshes) : null;
      const names = ['RTO', 'OFF', '1', '2', '3', 'MAX'];
      this._hit([0.005, 0.537, -16.59], [0.04, 0.04, 0.04], { label: () => `AUTO BRAKE: ${names[this.autobrake + 1]}`, cursor: 'ew-resize',
        click: (p) => { this.autobrake = clamp(this.autobrake + (p.x > 0 ? 1 : -1), -1, 4); this._click(); },
        wheel: (d) => { this.autobrake = clamp(this.autobrake + d, -1, 4); } });
      if (piv) this.anims.push(() => { piv.rotation.z = -this.autobrake * 0.5; });
    }
    // ---- pedestal: thrust levers (drag), speedbrake, flaps, parking brake, start levers ----
    const lever = (handle, half, pivotYZ, label, guide, get, setV, range, opts = {}) => {
      const meshes = this._grab([handle[0], (handle[1] + pivotYZ[0]) / 2 + 0.02, handle[2]], half, 0.2);
      const piv = meshes.length ? this._pivot([handle[0], pivotYZ[0], pivotYZ[1]], meshes) : null;
      const ctl = { label, guide, cursor: 'ns-resize', drag: (dy) => setV(get() - dy * 0.006), wheel: (d) => setV(get() + d * (opts.step || 0.05)), click: opts.click };
      this._hit(handle, opts.size || [0.05, 0.05, 0.06], ctl);
      if (piv) this.anims.push(() => { piv.rotation.x = range(get()); });
      return ctl;
    };
    const thr = () => S().engine?.throttle ?? c.throttle ?? 0;
    const setThr = (v) => { this.at.on = false; set('engine.throttle', clamp(v, 0, 1)); };
    lever([-0.058, 0.331, -16.108], [0.022, 0.09, 0.06], [0.14, -16.2], () => `Gaz kolu 1: %${Math.round(thr() * 100)}`, 'Thrust levers', thr, setThr, (v) => -v * 38 * DEG, { size: [0.045, 0.05, 0.05] });
    lever([0.012, 0.331, -16.108], [0.022, 0.09, 0.06], [0.14, -16.2], () => `Gaz kolu 2: %${Math.round(thr() * 100)}`, 'Thrust levers', thr, setThr, (v) => -v * 38 * DEG, { size: [0.045, 0.05, 0.05] });
    const sbGet = () => (this.sbArmed && (c.speedbrake || 0) < 0.01 ? 0.08 : c.speedbrake || 0);
    lever([-0.136, 0.29, -16.364], [0.02, 0.08, 0.05], [0.16, -16.42], () => `Speedbrake: ${this.sbArmed && !c.speedbrake ? 'ARMED' : c.speedbrake >= 0.99 ? 'UP' : c.speedbrake > 0.01 ? 'FLIGHT DETENT' : 'DOWN'}`, 'Speedbrake', sbGet,
      (v) => { this.sbArmed = false; c.speedbrake = v < 0.04 ? 0 : v < 0.25 ? 0.5 : v < 0.75 ? 0.5 : 1; },
      (v) => v * 45 * DEG,
      { click: (p) => { if (!c.speedbrake && !this.sbArmed) this.sbArmed = true; else if (this.sbArmed) { this.sbArmed = false; c.speedbrake = 0.5; } else if (c.speedbrake < 0.99) c.speedbrake = 1; else { c.speedbrake = 0; } this._click(); } });
    const notches = fm.spec.flapNotches;
    const flapIdx = () => notches.reduce((b, n, i) => (Math.abs(n - c.flaps) < Math.abs(notches[b] - c.flaps) ? i : b), 0);
    const flapName = () => fm.spec.flapNames?.[flapIdx()] ?? '';
    lever([0.095, 0.319, -16.335], [0.02, 0.08, 0.05], [0.16, -16.4], () => `Flap kolu: ${flapName()} (tıkla: üst yarı yukarı / alt yarı aşağı)`, 'Flaps',
      () => flapIdx() / (notches.length - 1), (v) => { c.flaps = notches[clamp(Math.round(v * (notches.length - 1)), 0, notches.length - 1)]; },
      (v) => v * 50 * DEG,
      { step: 1 / (notches.length - 1), click: (p) => { const i = clamp(flapIdx() + (p.y > 0 ? -1 : 1), 0, notches.length - 1); c.flaps = notches[i]; this._click(); } });
    this._toggle([-0.115, 0.193, -16.083], 'Park freni', () => !!c.parkingBrake, (v) => { c.parkingBrake = v; }, { guide: 'Parking brake', size: [0.04, 0.03, 0.04] });
    for (let i = 0; i < 2; i++) {
      const x = i ? -0.011 : -0.032, key = `engine${i + 1}.fuel`;
      const meshes = this._grab([x, 0.25, -16.075], [0.011, 0.04, 0.03], 0.08);
      const piv = meshes.length ? this._pivot([x, 0.22, -16.09], meshes) : null;
      const get = () => !!S()[`engine${i + 1}`]?.fuel;
      this._hit([x, 0.265, -16.075], [0.018, 0.04, 0.04], { label: () => `Start kolu ${i + 1}: ${get() ? 'IDLE' : 'CUTOFF'}`, guide: `Fuel cutoff ${i + 1}`, click: () => { set(key, !get()); this._click(); } });
      if (piv) this.anims.push(() => { piv.rotation.x = get() ? 0 : 0.5; });
    }
    // ---- overhead ----
    const L = () => S().lights || {};
    const light = (k) => [() => !!L()[k], (v) => set('lights.' + k, v)];
    for (const x of [-0.307, -0.28, -0.245, -0.221]) this._toggle([x, 1.039, -16.33], 'LANDING lights', ...light('landing'), { guide: 'Landing lights' });
    for (const x of [-0.186, -0.152]) this._toggle([x, 1.052, -16.341], 'RUNWAY TURNOFF', ...light('taxi'));
    this._toggle([-0.12, 1.053, -16.342], 'TAXI light', ...light('taxi'), { guide: 'Taxi light' });
    this._toggle([0.177, 1.052, -16.342], 'LOGO light', () => !!this.logo, (v) => { this.logo = v; });
    this._hit([0.218, 1.052, -16.342], [0.03, 0.04, 0.04], { label: () => `POSITION: ${['OFF', 'STEADY', 'STROBE & STEADY'][this.posLights]}`, guide: 'Nav lights',
      click: () => { this.posLights = (this.posLights + 1) % 3; set('lights.nav', this.posLights > 0); set('lights.strobe', this.posLights === 2); this._click(); } });
    this._toggle([0.261, 1.052, -16.342], 'ANTI COLLISION (beacon)', ...light('beacon'), { guide: 'Beacon' });
    this._toggle([0.291, 1.052, -16.342], 'WING lights', () => !!this.wingLt, (v) => { this.wingLt = v; });
    this._toggle([0.323, 1.052, -16.341], 'WHEEL WELL lights', () => !!this.wwLt, (v) => { this.wwLt = v; });
    for (let i = 0; i < 2; i++) {
      const x = i ? 0.097 : -0.032;
      const e = () => this.sys.eng?.[i];
      this._knob([x, 1.045, -16.341], `ENGINE START ${i + 1} (tıkla: GRD)`, () => {}, { guide: `Engine ${i + 1} start`, size: [0.04, 0.05, 0.05],
        click: () => { press(`engine${i + 1}.start`); set(`engine${i + 1}.ign`, true); } });
      this.anims.push(() => {});
      void e;
    }
    this._toggle([0.033, 1.053, -16.342], 'IGNITION', () => !!S().engine1?.ign, (v) => { set('engine1.ign', v); set('engine2.ign', v); });
    for (const [x, n] of [[-0.188, 'FUEL PUMP 1 AFT'], [-0.156, 'FUEL PUMP 1 FWD'], [-0.106, 'FUEL PUMP 2 FWD'], [-0.073, 'FUEL PUMP 2 AFT']]) {
      this._toggle([x, 1.12, -16.208], n, () => this.pumps !== false, (v) => { this.pumps = v; });
    }
    this._knob([-0.129, 1.142, -16.149], 'CROSSFEED', () => set('fuel.crossfeed', !S().fuel?.crossfeed), { guide: 'Crossfeed' });
    this._toggle([-0.289, 1.321, -15.786], 'BATTERY', () => !!S().electrical?.battery, (v) => set('electrical.battery', v), { guide: 'Battery' });
    this._toggle([-0.121, 1.257, -15.932], 'GEN 1', () => !!S().electrical?.gen1, (v) => set('electrical.gen1', v), { guide: 'Gen 1' });
    this._toggle([-0.078, 1.257, -15.932], 'GEN 2', () => !!S().electrical?.gen2, (v) => set('electrical.gen2', v), { guide: 'Gen 2' });
    // ---- yokes: column pitch (floor pivot) + wheel roll ----
    // The checklist cards, their printed lines and the clip on the hub hid the PFDs: removed. Every part riding on a
    // yoke (horns, grips, trim / AP-disconnect / mic buttons, the "737" plate) is collected by volume so nothing is
    // left floating; the column is set 8 cm lower / 2 cm forward (with the 6 cm higher design eye the PFD clears it).
    const YOKE_DROP = [0, -0.08, -0.02];
    this.yokes = [];
    for (const xc of [-0.557, 0.471]) {
      const near = (m, dx, y0, y1, z0, z1) => Math.abs(m.c.x - xc) < dx && m.c.y > y0 && m.c.y < y1 && m.c.z > z0 && m.c.z < z1;
      for (const m of this.meshes) {
        if (m.taken) continue;
        const card = /^Cube(256|258|260|262)_/.test(m.o.name) || (/^(Plane|Text)/.test(m.o.name) && near(m, 0.065, 0.4, 0.7, -16.24, -16.19)) || (/^Sphere/.test(m.o.name) && near(m, 0.05, 0.62, 0.68, -16.23, -16.18));
        if (card) { m.o.visible = false; m.taken = true; }
      }
      const wheel = [], column = [];
      for (const m of this.meshes) {
        if (m.taken) continue;
        if (near(m, 0.25, 0.38, 0.76, -16.31, -16.18) && Math.max(m.s.x, m.s.y, m.s.z) < 0.45) { wheel.push(m.o); m.taken = true; }
        else if (near(m, 0.08, -0.3, 0.7, -16.45, -16.18) && m.s.y > 0.5 && m.s.y < 0.9) { column.push(m.o); m.taken = true; }
      }
      if (!wheel.length && !column.length) continue;
      const colP = this._pivot([xc, -0.2, -16.33], column);
      const wheelP = this._pivot([xc, 0.545, -16.245], wheel, colP);
      colP.position.x += YOKE_DROP[0]; colP.position.y += YOKE_DROP[1]; colP.position.z += YOKE_DROP[2];
      this.yokes.push({ colP, wheelP });
      // like MSFS: click the yoke hub to hide / show the yokes
      this._hit([xc, 0.545 + YOKE_DROP[1], -16.245 + YOKE_DROP[2]], [0.09, 0.07, 0.05], { label: () => (this.yokesHidden ? 'Yoke: göster' : 'Yoke: gizle'), click: () => {
        this.yokesHidden = !this.yokesHidden;
        for (const y of this.yokes) y.colP.visible = !this.yokesHidden;
        this._click();
      } });
    }
    // every other switch / knob / key of the model
    try { this.autoCounts = autoControls(this); } catch (e) { console.warn('737 auto controls', e); }
  }

  _atMode(m) {
    if (!this.at.arm) return;
    this.at.on = !(this.at.on && this.at.mode === m);
    this.at.mode = m;
    this.at.i = 0;
  }

  _vsMode() {
    const ap = this.sys.ap;
    if (!ap.on) this.sys.press('ap.AP');
    if (ap.vertical === 'ALT') this.sys.press('ap.ALT');
    this.vsMode = true;
    this.flch = false;
    this.mcp.vs = clamp(Math.round((this._r?.vsi || 0) / 100) * 100, -1500, 1500);
    this.sys.set('ap.vsTarget', this.mcp.vs);
    ap.armAlt = true;
  }

  _flch() {
    const ap = this.sys.ap, r = this._r || {};
    if (!ap.on) this.sys.press('ap.AP');
    if (ap.vertical === 'ALT') this.sys.press('ap.ALT');
    const up = this.mcp.alt > (r.altitude || 0);
    this.flch = true;
    this.vsMode = false;
    this.mcp.vs = up ? 1500 : -1500;
    this.sys.set('ap.vsTarget', this.mcp.vs);
    this.sys.set('ap.altTarget', this.mcp.alt);
    ap.armAlt = true;
    if (this.at.arm) { this.at.on = true; this.at.mode = up ? 'N1' : 'SPD'; }
  }

  _lnav() {
    if (!this.dest) return;
    if (!this.sys.ap.on) this.sys.press('ap.AP');
    if (this.sys.ap.lateral !== 'HDG') this.sys.press('ap.HDG');
    this.lnav = true;
  }

  // FMA columns: [A/T, roll, pitch, AP status, roll armed, pitch armed]
  fma(r) {
    const ap = this.sys.ap, at = this.at;
    const atTxt = !at.arm ? '' : !at.on ? 'ARM' : at.mode === 'N1' ? 'N1' : at.mode === 'RETARD' ? 'RETARD' : 'MCP SPD';
    let roll = '', pitch = '', armR = '', armP = '';
    if (ap.on) {
      roll = this.lnav ? 'LNAV' : ap.lateral === 'HDG' ? 'HDG SEL' : ap.lateral === 'NAV' ? 'VOR/LOC' : ap.lateral === 'APR' ? 'VOR/LOC' : 'CWS R';
      pitch = ap.vertical === 'ALT' ? 'ALT HOLD' : ap.vertical === 'GS' ? 'G/S' : this.flch ? (this.mcp.vs > 0 ? 'LVL CHG' : 'LVL CHG') : 'V/S';
      if (ap.armLat) armR = ap.armLat === 'APR' ? 'VOR/LOC' : 'VOR/LOC';
      if (ap.armGs) armP = 'G/S';
      else if (ap.armAlt && ap.vertical !== 'ALT') armP = 'ALT ACQ';
    }
    return [atTxt, roll, pitch, ap.on ? (this.cmd ? `CMD` : 'CMD') : this.fd[0] ? 'FD' : '', armR, armP];
  }

  // ---------------------------------------------------------------------------------------- per frame
  update(dt, r, inside) {
    this.inside = inside;
    this._r = r;
    if (!r || !this.model) return;
    const st = this.sys.state, fm = this.fm, c = fm.controls, ap = this.sys.ap;
    this._powered = !!r.powered;
    // keep the MCP in step with the autopilot (keys / AP window can change the targets too)
    if (st.ap) {
      if (Math.abs(st.ap.hdgBug - this.mcp.hdg) > 0.5) this.mcp.hdg = wrap360(st.ap.hdgBug);
      if (Math.abs(st.ap.altTarget - this.mcp.alt) > 1) this.mcp.alt = st.ap.altTarget;
    }
    if (!ap.on) { this.flch = false; this.vsMode = false; this.lnav = false; }
    if (ap.on && ap.vertical === 'ALT') { this.flch = false; this.vsMode = false; if (this.at.on && this.at.mode === 'N1') this.at.mode = 'SPD'; }
    // LNAV: steer the heading bug to the destination airport
    if (this.lnav && this.dest && ap.on) {
      const P = fm.pos, brg = (Math.atan2(this.dest.x - P[0], -(this.dest.z - P[2])) / DEG + 360) % 360;
      if (Math.abs(((brg - this.mcp.hdg + 540) % 360) - 180) > 0.5) { this.mcp.hdg = wrap360(brg); this.sys.set('ap.hdgBug', this.mcp.hdg); }
      if (ap.lateral !== 'HDG') this.lnav = false;
    }
    // autothrottle
    if (this.at.on && this.at.arm && dt > 0) {
      let tgt;
      if (this.at.mode === 'N1') {
        const n1 = ((r.n1?.[0] || 0) + (r.n1?.[1] || 0)) / 2;
        this.at.n1Tgt = fm.onGround ? 96 : 92;
        tgt = clamp((st.engine.throttle || 0) + (this.at.n1Tgt - n1) * 0.02 * dt, 0, 1);
      } else {
        const err = this.mcp.spd - (r.ias || 0);
        this.at.i = clamp(this.at.i + err * dt * 0.004, -0.4, 0.4);
        const accel = this._lastIas != null ? ((r.ias || 0) - this._lastIas) / dt : 0;
        tgt = clamp(0.55 + err * 0.03 - accel * 0.12 + this.at.i, 0, 0.98);
        tgt = approach(st.engine.throttle || 0, tgt, dt * 0.25);
        if (fm.onGround && (r.ias || 0) < 60) { this.at.on = false; }
      }
      this.sys.set('engine.throttle', tgt);
    }
    this._lastIas = r.ias || 0;
    // speedbrake ARMED: deploys on touchdown
    if (this.sbArmed && fm.onGround && (r.ias || 0) > 60 && (st.engine.throttle || 0) < 0.2) { c.speedbrake = 1; this.sbArmed = false; }
    // autobrake (after touchdown, throttles idle): decel 1 ≈ 0.12 g .. MAX ≈ 0.4 g; RTO above 90 kt with throttles idle
    if (fm.onGround && (st.engine.throttle || 0) < 0.08 && this.autobrake !== 0) {
      const gs = r.gs || 0;
      if (gs > 25 && (this.autobrake > 0 || (this.autobrake < 0 && gs > 90 && !this._rtoDone))) {
        const want = this.autobrake < 0 ? 0.9 : [0, 0.3, 0.45, 0.6, 0.9][this.autobrake];
        c.brake = Math.max(c.brake || 0, want);
        this._abActive = true;
      } else if (this._abActive) { c.brake = 0; this._abActive = false; if (this.autobrake < 0) this._rtoDone = true; }
    } else if (this._abActive && !fm.onGround) this._abActive = false;
    if (!fm.onGround) this._rtoDone = false;
    // generators follow the engines (no APU / bus switching in this model)
    // flight director command (for the PFD bars)
    this.fdCmd = { pitch: ap.on ? clamp(((st.ap?.vsTarget || 0) - (r.vsi || 0)) / 500, -6, 6) : 0, roll: ap.on && ap.lateral === 'HDG' ? clamp((((st.ap.hdgBug - (r.heading || 0) + 540) % 360) - 180) * 0.5 - (r.bank || 0), -12, 12) : 0 };
    // logo lights on the fin
    if (this.ac._logoLit) this.ac._logoLit.value = this.logo && this.world?.isNight && r.powered ? 0.6 : 0;
    if (!inside) return;
    // night: backlit legends + panel flood (PANEL / FLOOD knobs, needs power)
    this._nightK = approach(this._nightK ?? 0, this.world?.isNight ? 1 : 0, dt * 0.5);
    this.look?.night(this._nightK, !!r.powered && this.panelLt !== false);
    for (const a of this.anims) a();
    this.autoAnim?.(dt);
    // yokes
    const s = fm.surf || {};
    for (const y of this.yokes) {
      // 737: column ~14° aft (pull) / 10° forward; wheel ±80° (real stops ≈ ±107°, keyed to full aileron here)
      const el = clamp(s.elevator || 0, -1, 1);
      y.colP.rotation.x = el * (el > 0 ? 14 : 10) * DEG;
      y.wheelP.rotation.z = -clamp(s.aileron || 0, -1, 1) * 80 * DEG;
    }
    this.displays?.update(dt, r, inside);
  }

  // ---------------------------------------------------------------------------------------- pointer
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
        if (this.drag.ctl.drag) { this.drag.acc += dy; const st = Math.trunc(this.drag.acc / (this.drag.ctl.cursor === 'ew-resize' ? 8 : 1)); if (st) { this.drag.ctl.drag(this.drag.ctl.cursor === 'ew-resize' ? st : this.drag.acc); this.drag.acc = 0; } }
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
