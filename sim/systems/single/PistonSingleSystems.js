// Light piston singles on the jet code path (Cirrus SR22, Piper PA-18): JetSystems (radios, autopilot, instruments, buses) with
// one piston engine, fixed landing gear, avgas in two wing tanks chosen by a LEFT / RIGHT selector, electric or hand-lever flaps.
// Engine 2 is a read-only view of engine 1 as in SingleJetSystems. spec.caps (SR22) = airframe parachute.
// State: engine.{throttle, mixture, magnetos 0 OFF 1 R 2 L 3 BOTH 4 START, pump, carbHeat}, fuel.selector 'LEFT' | 'RIGHT' | 'OFF',
// electrical.{battery, bat2, gen1, gen2, avionics}, caps. engine1.fuel follows the selector.
// Readouts beyond JetSystems: pistonSingle, rpm, map, hp, egt, cht (F), fuelLeft / fuelRight (gal), fuelCapGal, caps.
import { clamp, cToF } from '../util.js';
import { JetSystems } from '../jet/JetSystems.js';
import { SingleEngine } from './singleEngine.js';

export const AVGAS = 6.0; // lb / US gal
const SEL = ['LEFT', 'RIGHT', 'OFF'];

export class PistonSingleSystems extends JetSystems {
  constructor(fm, world) {
    super(fm, world);
    const spec = fm.spec, main = (this.main = new SingleEngine({ D: spec.propDiameter, ...(spec.engines[0].piston || {}) }));
    this.eng = this.engines = [main, Object.assign(Object.create(main), { starter: false, ignOn: false, ff: 0, reset() {}, update() { return this; }, setSteady() {}, startPress: () => false })];
    this._specIdx = [0, 0]; this._nSpec = 1; this._side = null; this._thr = [0]; fm.jetThrust = this._thr;
    this.single = this.pistonSingle = true;
    const F = this.fuel; F.wingCap = F.sideCap; F.tipCap = 0;
    F.source = () => (this.state?.fuel.selector === 'RIGHT' ? 1 : 0);
    this.volts = spec.volts || 28;
    this.reset('cold');
  }

  reset(mode) {
    super.reset(mode);
    if (!this.pistonSingle) return; // (call from the base constructor)
    const st = this.state;
    st.caps = false; this.capsT = 0; this.capsOpen = 0; this.capsDown = 0;
    this.fm.controls.gear = 1; st.gear.handle = 'DOWN'; this._snapGear();
    this.fm.flapMotor = true;
    this._syncSel();
  }

  // the engine needs its controls before JetSystems puts it into a steady state
  _applyPending(atReset = false) {
    const st = this.state, hot = this._pending && this._pending.mode !== 'cold';
    if (atReset || st.engine.magnetos === undefined) {
      const alt = this.fm.pos[1] * 3.28084;
      Object.assign(st.engine, { mixture: hot ? this.bestMixture(this._pending.mode === 'air' ? alt : 0) : 0, magnetos: hot ? 3 : 0, pump: false, carbHeat: false });
      st.fuel.selector = hot || this.fm.spec.fuelOnCold ? 'LEFT' : 'OFF'; st.electrical.bat2 = hot; st.engine1.fuel = st.engine2.fuel = st.fuel.selector !== 'OFF';
    }
    this._ctl();
    super._applyPending(atReset);
  }

  bestMixture(altFt) { return this.main && altFt > 3000 ? clamp(1 - (altFt - 3000) / 30000, 0.55, 1) : 1; }
  _snapGear() { super._snapGear(1); }
  _mirrorGear() { this.fm.controls.gear = 1; this.state.gear.handle = 'DOWN'; }
  _syncSel() { const st = this.state; st.engine1.fuel = st.engine2.fuel = st.fuel.selector !== 'OFF'; st.fuel.crossfeed = false; }

  _ctl() {
    if (!this.main) return;
    const e = this.state.engine, c = this.main.ctl;
    c.mixture = e.mixture ?? 0; c.mags = Math.min(3, e.magnetos ?? 0); c.pump = !!e.pump && !!this.powered; c.carbHeat = !!e.carbHeat;
  }

  _cruiseLever(c) {
    if (!this.main) return 0.7;
    const s = this.fm.spec, S = s.ref.area, W = (s.mass + (this.fm.massDelta || 0)) * 9.81, q = Math.max(c.qbar, 400), CL = W / (q * S), D = q * S * ((s.cd0Est || 0.026) + (CL * CL) / (Math.PI * 0.78 * s.downwashAR));
    let lo = 0, hi = 1; for (let i = 0; i < 9; i++) { const t = (lo + hi) / 2; this.main.setSteady(t, c); if (this.main.thrust < D) lo = t; else hi = t; }
    return clamp(lo, 0.1, 1);
  }

  _syncFuelState() { super._syncFuelState(); const s = this.state.fuel; s.left = s.leftLbs / AVGAS; s.right = s.rightLbs / AVGAS; }

  set(path, value) {
    const st = this.state;
    if (path.startsWith('engine2.')) path = path.replace('engine2', 'engine1');
    if (path === 'engine.reverse' || path === 'gear.handle' || path === 'fuel.crossfeed') return;
    if (path === 'engine.mixture') { st.engine.mixture = clamp(+value || 0, 0, 1); this._userSet.add(path); return; }
    if (path === 'engine.magnetos') {
      const v = clamp(Math.round(+value || 0), 0, 4);
      if (v === 4 && st.engine.magnetos !== 4) this._start(0);
      if (v !== 4) this.main.starter = false;
      st.engine.magnetos = v; return;
    }
    if (path === 'fuel.selector') { const v = String(value).toUpperCase(); if (SEL.includes(v)) { st.fuel.selector = v; this._syncSel(); } return; }
    if (path === 'engine1.fuel') return this.set('fuel.selector', value ? 'LEFT' : 'OFF');
    if (path === 'fuel.left' || path === 'fuel.right') return super.set(path + 'Lbs', (+value || 0) * AVGAS);
    super.set(path, value);
  }
  toggle(path) {
    if (path === 'engine.reverse' || path === 'gear.handle') return;
    if (path === 'engine1.fuel' || path === 'fuel.selector') return this.set('fuel.selector', this.state.fuel.selector === 'OFF' ? 'LEFT' : 'OFF');
    return super.toggle(path);
  }
  release(path) { if (path === 'engine.magnetos' && this.state.engine.magnetos === 4) { this.main.starter = false; this.state.engine.magnetos = 3; } }
  press(b) {
    if (/^ap\./.test(b) && this.fm.spec.noAutopilot) return;
    if (/^engine[12]?\.start$/.test(b)) { this.set('engine.magnetos', 4); this._startHold = 3; return; }
    if (/^gear\./.test(b)) return;
    if (b === 'engine.prime') { if (!this.main.lit && this.state.fuel.selector !== 'OFF') { this.main.prime = Math.min(1, this.main.prime + 0.25); this.fm.primeSeen = this.main.prime > 0.6; } return; }
    return super.press(b);
  }

  _writeOutputs() {
    super._writeOutputs(); const fm = this.fm, e = this.main; if (!e) return;
    fm.rpm = e.rpm; fm.propRpm = [e.rpm]; fm.enginePower = fm.crashed ? 0 : e.bhpFrac;
    fm.propShaft = { power: fm.crashed ? 0 : Math.max(0, e.hp) * 745.7, rpm: e.rpm };
  }

  update(dt, env = {}) {
    if (!(dt > 0)) return;
    const st = this.state, fm = this.fm;
    st.engine.reverse = 0; fm.controls.speedbrake = 0;
    if (this._startHold > 0) { this._startHold -= dt; if (this._startHold <= 0 || this.main.running) { this._startHold = 0; this.release('engine.magnetos'); } }
    if (!fm.spec.alt2) st.electrical.gen2 = st.electrical.gen1;
    this._ctl();
    super.update(dt, env);
    fm.flapMotor = fm.spec.manualFlaps ? true : this.powered;
    this.wind = env.wind || null;
    if (st.caps && fm.spec.caps) this._caps(dt, env);
  }

  // Cirrus Airframe Parachute System: rocket-extracted reefed canopy opens over ~5 s, brings the aircraft level and down at
  // spec.caps.sink; it collapses on the ground.
  _caps(dt, env) {
    const fm = this.fm, C = fm.spec.caps, down = fm.onGround && Math.hypot(...fm.vel) < 12;
    if (this.capsT < 5 || !down) this.capsT += dt;
    this.capsDown = down ? Math.min(1, (this.capsDown || 0) + dt / 4) : 0;
    const t = this.capsT, open = (this.capsOpen = clamp(t < 0.7 ? 0 : t < 2.5 ? 0.12 * ((t - 0.7) / 1.8) : 0.12 + 0.88 * ((t - 2.5) / 2.5), 0, 1) * (1 - this.capsDown));
    if (!open) return;
    const w = env.wind || [0, 0, 0], v = [0, 1, 2].map((i) => fm.vel[i] - (w[i] || 0)), V = Math.hypot(...v), rho = 1.225 * Math.pow(Math.max(0.1, 1 - 2.2558e-5 * Math.max(0, fm.pos[1])), 4.256);
    const k = Math.min((3 * 9.81 * dt) / Math.max(V, 0.5), (rho * V * C.cda * open * open * dt) / (2 * (fm.spec.mass + (fm.massDelta || 0))));
    for (let i = 0; i < 3; i++) fm.vel[i] -= (v[i] * k) / (1 + k);
    const [x, y, z, q] = fm.q, up = [2 * (x * y + q * z), 1 - 2 * (x * x + z * z), 2 * (y * z - q * x)], g = 2.6 * open * dt, d = Math.exp(-1.8 * open * dt);
    fm.w[0] = fm.w[0] * d + up[2] * g; fm.w[1] *= d; fm.w[2] = fm.w[2] * d - up[0] * g;
  }

  readouts(env = {}) {
    const r = super.readouts(env), e = this.main, F = this.fuel, st = this.state, P = this.powered, pw = (v) => (P ? v : 0), L = F.side(0), R = F.side(1), low = (this.fm.spec.lowFuelGal || 5) * AVGAS, k = this.volts / 28;
    const mech = this.fm.spec.mechGauges; // direct-reading engine gauges work without electrical power
    Object.assign(r, {
      pistonSingle: true, singleEngine: true, volts: r.volts * k,
      rpm: e.rpm, map: e.map, hp: e.hp, pctPower: 100 * Math.max(0, e.hp) / e.c.hp, egt: pw(e.egtF), cht: mech ? e.chtF : pw(e.chtF), oilTemp: mech ? cToF(e.oilTempC) : pw(cToF(e.oilTempC)), oilPress: mech ? e.oilPress : pw(e.oilPress),
      fuelFlow: pw(e.ff / AVGAS), fuelFlowPph: [e.ff], fuelLeft: L / AVGAS, fuelRight: R / AVGAS, fuelTotalGal: (L + R) / AVGAS, fuelCapGal: F.totalCap / AVGAS, fuelPressure: e.lit || (st.engine.pump && P) ? (e.c.carb ? 5 : 22) : 0,
      thrust: [e.thrust], thrustLbs: [e.thrust / 4.44822], engines: [r.engines[0]], engineRough: e.rough, mixturePhi: e.phi || 0, suction: clamp(e.rpm / 1100, 0, 1) * 5,
      reverse: 0, reverserPos: null, gearOverspeed: false, stallWarning: this.stickShaker || (r.stallWarning && !this._wow()), caps: !!st.caps,
    });
    const a = r.annunciators;
    for (const n of ['ign1', 'ign2', 'start2', 'oilPress2', 'hydPress', 'gearUnsafe', 'gearHorn', 'crossfeed', 'rev1', 'rev2']) a[n] = false;
    Object.assign(a, { oilPress: P && e.oilPress < 10, oilPress1: P && e.oilPress < 10, lowFuelL: P && L < low, lowFuelR: P && R < low, fuelImbalance: P && Math.abs(L - R) > 60 });
    a.masterWarning = !!(this.overspeed || this.stickShaker || (P && a.oilPress && e.lit)); a.masterCaution = !!(a.gen1 || a.lowFuelL || a.lowFuelR || a.lowVolts || a.fuelImbalance);
    r.raw.fuelLeft = L / AVGAS; r.raw.fuelRight = R / AVGAS;
    return r;
  }
}
