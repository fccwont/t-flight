// Single-engine turboprop systems (Grob G 120TP: 1x Rolls-Royce M250-B17F, 5-blade constant-speed reversing MT propeller).
// JetSystems supplies electrics, fuel, radios, autopilot, gear and instruments; the engine here is a free-turbine model with
// the interface JetSystems expects from a Turbofan. As in SingleJetSystems, engine 2 is a read-only view of engine 1.
// Extra outputs: fm.propShaft = { power W, rpm } (slipstream / torque / gyroscopic terms in fdm.js, spec.turboprop),
// readouts np / torque / tot. state.engine.reverse works as beta / reverse (on the wheels only, power lever at idle).
import { JetSystems } from './JetSystems.js';
import { clamp, lag, approach } from '../util.js';

const HP = 745.7;
export const TP = {
  hp: 450, hpCont: 380, npGov: 2030, // take-off (5 min) / maximum continuous shaft power, governed propeller rpm (type certificate)
  thermo: 505, // hp the core could give at sea level ISA: keeps the torque limit to ~4000 ft
  ngIdle: 63, ngMax: 103, ngZero: 58, starterNg: 19, lightNg: 12, starterOut: 55, starterLimit: 60,
  totIdle: 480, totMax: 790, totStart: 760, kp: 4.4e-6, sfc: 0.6, area: Math.PI * 1.05 * 1.05,
};

export class TurbopropEngine {
  constructor(o = {}) { this.c = { ...TP, ...o }; this.maxThrust = 7000; this.ffScale = 1; this.reset('cold', 15); }

  reset(mode = 'cold', oatC = 15) {
    Object.assign(this, { ng: 0, np: 0, hp: 0, trq: 0, itt: oatC, oilPress: 0, oilTempC: oatC, ff: 0, thrust: 0, gross: 0, lit: false, starter: false, startT: 0, lightT: 0, rev: 0, feather: 1, ignOn: false, dieReason: '', startAborted: false });
    if (mode !== 'cold') Object.assign(this, { lit: true, ng: this.c.ngIdle, np: 1150, itt: this.c.totIdle, oilPress: 95, oilTempC: 70, ff: 75, feather: 0, hp: 9 });
  }

  get n1() { return this.ng; } get n2() { return this.ng; }
  get running() { return this.lit && this.ng >= 50; }
  get starting() { return this.starter || (this.lit && this.ng < this.c.ngIdle - 3); }

  startPress(canStart) {
    if (this.starter) { this.starter = false; this.startAborted = true; return false; }
    if ((this.lit && this.ng >= 50) || !canStart) return false;
    this.starter = true; this.startT = 0; this.startAborted = false; return true;
  }

  _thermo(k) { const s = k.sigma ?? 1, ram = Math.pow(1 + 0.2 * (k.mach || 0) ** 2, 2.6); return this.c.thermo * Math.pow(s, 0.82) * ram * clamp(1 - 0.004 * ((k.oatC ?? 15) - (15 - 0.0019812 * (k.altFt || 0))), 0.7, 1.1); }
  _ngFor(hp, k) { return this.c.ngZero + (this.c.ngMax - this.c.ngZero) * Math.pow(clamp(hp / this._thermo(k), 0, 1), 1 / 1.9); }
  _hpAt(ng, k) { return this._thermo(k) * Math.pow(clamp((ng - this.c.ngZero) / (this.c.ngMax - this.c.ngZero), 0, 1.02), 1.9); }
  _ngCmd(lever, k) { return Math.max(this.c.ngIdle + 5 * clamp((k.altFt || 0) / 20000, 0, 1), this._ngFor(this.c.hp * clamp(lever, 0, 1), k)); }

  // momentum theory with a profile / tip efficiency that rises with airspeed; idling blades act as an air brake
  propThrust(P, V, rho) {
    const A = this.c.area; let T = 0;
    if (P > 0) {
      const Pu = P * (0.57 + 0.322 * Math.sqrt(clamp(V / 55, 0, 1))) * (1 - this.feather); let w = Math.cbrt(Pu / (2 * rho * A));
      for (let i = 0; i < 8; i++) { const g = 2 * rho * A * (V + w) * (V + w) * w - Pu, d = 2 * rho * A * (V + w) * (V + 3 * w); w = Math.max(0.01, w - g / Math.max(d, 1)); }
      T = 2 * rho * A * (V + w) * w;
    }
    const f = this.feather, free = clamp(1 - P / 45000, 0, 1);
    return T - 0.5 * rho * V * V * (0.34 * (1 - f) + 0.03 * f) * free;
  }

  _npTarget(P, V, rho) { return Math.min(this.c.npGov, Math.cbrt(Math.max(0, P) / (this.c.kp * rho)) + 11 * V) * (1 - this.feather); }

  _featherTarget() { return this.lit && this.ng > 40 ? 0 : 1; } // (PT6Engine: propeller lever, autofeather)
  _windmill() { return 0; }

  setSteady(lever, c) {
    const V = c.tas || 0, rho = c.rho || 1.225, k = { sigma: c.sigma, mach: c.mach, oatC: c.oatC, altFt: c.altFt };
    this.lit = true; this.starter = false; this.feather = 0; this.rev = 0; this.ng = this._ngCmd(lever, k); this.hp = Math.min(this.c.hp, this._hpAt(this.ng, k));
    this.np = this._npTarget(this.hp * HP, V, rho); this.itt = this._tot(k); this.oilPress = 120; this.oilTempC = 80; this.ff = this._ff();
    this.trq = this._trq(); this.gross = this.thrust = this.propThrust(this.hp * HP, V, rho);
  }
  _tot(k) { return this.c.totIdle + (this.c.totMax - this.c.totIdle) * Math.pow(clamp((this.ng - this.c.ngIdle) / (this.c.ngMax - this.c.ngIdle), 0, 1.05), 1.35) + 0.8 * ((k.oatC ?? 15) - 15); }
  _ff() { return 62 + this.c.sfc * this.hp * 0.86; } // lb/h: 1.8 kg/min at 90 % torque
  _trq() { return this.np > 60 ? (100 * this.hp * this.c.npGov) / (this.c.hp * this.np) : 0; }

  update(dt, k) {
    const c = this.c, V = (k.mach || 0) * 20.0468 * Math.sqrt(k.oatC + 273.15), rho = (k.sigma ?? 1) * 1.225;
    if (this.starter) {
      this.startT += dt;
      if (k.starterPower <= 0.05 || (this.lit && this.ng >= c.starterOut)) this.starter = false;
      else if (this.startT > c.starterLimit) { this.starter = false; this.startAborted = !this.lit; }
    }
    this.ignOn = (this.starter && !!k.ignPower) || !!k.ign;
    if (k.disabled) { if (this.lit) this.dieReason = 'damage'; this.lit = false; this.lightT = 0; }
    else if (this.lit) { if (!k.fuel) { this.lit = false; this.dieReason = k.fuelLever ? 'starved' : 'cutoff'; } }
    else if (k.fuel && this.ignOn && this.ng >= c.lightNg) { this.lightT += dt; if (this.lightT > 1.4) { this.lit = true; this.lightT = 0; this.dieReason = ''; } } else this.lightT = 0;
    // reverse: blades through flat pitch, then power with the lever
    const wantRev = k.revCmd > 0 && k.revDeploy && k.onGround; this.rev = approach(this.rev, wantRev ? 1 : 0, dt / 0.7);
    // gas generator
    if (this.lit) {
      const cmd = wantRev ? this._ngCmd(0.62 * clamp(k.revCmd, 0, 1), k) : this._ngCmd(k.lever, k);
      let d = clamp((cmd - this.ng) / 0.6, -14, 3 + 0.42 * Math.max(0, this.ng - c.ngIdle));
      if (this.ng < c.ngIdle) d = Math.min(d, 0.75 + 0.045 * (this.ng - 12) + (this.starter ? 0.7 * clamp(k.starterPower, 0, 1.1) : 0));
      this.ng = Math.max(0, this.ng + d * dt);
    } else { const t = this.starter ? c.starterNg * clamp(1.45 * k.starterPower, 0, 1.08) : 0; this.ng = t > this.ng ? approach(this.ng, t, ((t - this.ng) / 3.5) * dt + 1e-3) : approach(this.ng, t, (0.13 * (this.ng - t) + 0.4) * dt); }
    this.hp = this.lit ? Math.min(c.hp, Math.max(this.ng > 45 ? 6 : 0, this._hpAt(this.ng, k))) : 0;
    // propeller: governed above the fine-pitch stop; oil pressure lost = blades go to feather
    this.feather = approach(this.feather, this._featherTarget(k), dt / (this.lit ? 6 : 5));
    const npT = this.lit ? this._npTarget(this.hp * HP * (wantRev ? 1.6 : 1), V, rho) : this._windmill(V); this.np = lag(this.np, npT, npT > this.np ? 0.9 : this.lit ? 1.2 : 4, dt); if (this.np < 3 && !npT) this.np = 0;
    this.trq = lag(this.trq, this._trq(), 0.25, dt);
    const tot = this.lit ? (this.ng < c.ngIdle - 2 ? c.totStart - (c.totStart - c.totIdle) * Math.pow(clamp((this.ng - 14) / (c.ngIdle - 14), 0, 1), 1.4) : this._tot(k)) : k.oatC; this.itt = lag(this.itt, tot, this.lit ? 1.4 : 40, dt);
    this.ff = lag(this.ff, this.lit ? this._ff() : this.lightT > 0 ? 50 : 0, 0.5, dt);
    this.oilPress = lag(this.oilPress, this.ng < 3 ? 0 : 20 + 105 * clamp(this.ng / 90, 0, 1), 1.2, dt);
    this.oilTempC = lag(this.oilTempC, this.lit ? 58 + 0.3 * k.oatC + 22 * (this.hp / c.hp) : k.oatC, this.lit ? 120 : 600, dt);
    this.gross = this.propThrust(this.hp * HP, V, rho); let T = this.gross;
    if (this.rev > 0) { const st = Math.cbrt(2 * rho * c.area) * Math.pow(this.hp * HP * 0.6, 2 / 3); T = T * (1 - this.rev) - this.rev * (0.5 * st + 0.5 * rho * V * V * 0.75); }
    this.thrust = lag(this.thrust, T, 0.12, dt);
    return this;
  }
}

export class TurbopropSystems extends JetSystems {
  constructor(fm, world) {
    super(fm, world);
    const main = (this.main = new TurbopropEngine((fm.spec.engines[0] || {}).turboprop));
    this.eng = this.engines = [main, Object.assign(Object.create(main), { starter: false, ignOn: false, ff: 0, reset() {}, update() { return this; }, setSteady() {}, startPress: () => false })];
    this._specIdx = [0, 0]; this._nSpec = 1; this._side = null; this._thr = [0]; fm.jetThrust = this._thr;
    this.single = this.turboprop = true;
    this.reset('cold');
  }

  reset(mode) {
    super.reset(mode);
    this.state.fuel.crossfeed = true; // both wing tanks feed the collector tank (inverted flight included)
    this.spin = null; this.fm.extMoment = this.fm.ext = null; this.state.fuel.pump = this.mode !== 'cold'; this.state.electrical.ext = false; this.state.engine.propTest = false;
  }

  _cruiseLever(c) {
    const s = this.fm.spec, W = ((s.mass || 1420) + (this.fm.massDelta || 0)) * 9.81, q = Math.max(c.qbar, 500), S = s.ref.area, CL = W / (q * S), D = q * S * (0.0245 + (CL * CL) / (Math.PI * 0.76 * 7.86));
    return clamp((D * Math.max(c.tas, 20)) / 0.83 / (TP.hp * HP), 0.15, 1);
  }

  set(path, value) {
    if (path === 'fuel.crossfeed') value = true;
    if (path === 'electrical.ext' && value && !(this._wow() && Math.hypot(...this.fm.vel) < 1)) return; // ground cart only when parked
    if (path.startsWith('engine2.')) path = path.replace('engine2', 'engine1');
    super.set(path, value);
    if (path === 'engine1.fuel') this.state.engine2.fuel = this.state.engine1.fuel;
    if (path === 'engine1.ign') this.state.engine2.ign = this.state.engine1.ign;
    if (path === 'electrical.gen1') this.state.electrical.gen2 = this.state.electrical.gen1; // one GEN switch
  }
  press(b) { return super.press(b.startsWith('engine2.') ? b.replace('engine2', 'engine1') : b); }

  _writeOutputs() {
    super._writeOutputs(); const fm = this.fm, e = this.main; if (!e?.c) return;
    fm.rpm = e.np; fm.enginePower = fm.crashed ? 0 : clamp(e.hp / TP.hp, 0, 1);
    fm.propShaft = { power: fm.crashed ? 0 : e.hp * HP, rpm: e.np, rev: e.rev };
  }

  update(dt, env = {}) {
    const st = this.state, fm = this.fm; fm.controls.speedbrake = 0;
    const gearT = fm.controls.gear >= 0.5 ? 1 : 0; // electric gear / flap power pack, on demand
    st.hydraulics.auxPump = this._gearPosArr().some((p) => Math.abs(p - gearT) > 0.01) || Math.abs((fm.flap || 0) - (fm.controls.flaps || 0)) > 1e-3 || this.hyd < 1200;
    if (st.electrical.ext && !(this._wow() && Math.hypot(...fm.vel) < 1)) st.electrical.ext = false;
    this.extPower = !!st.electrical.ext;
    this._spin(dt, env);
    super.update(dt, env);
    if (st.engine.reverse > 0 && !this._wow()) st.engine.reverse = 0;
  }

  // Developed spin (spec.spin, G 120TP): the panel model stalls and drops a wing by itself, but its autorotation is too weak and
  // pitches up and down. With the stick held aft and rudder in, the rotation settles about the flight path at spec.spin.rate and
  // the angle of attack at spec.spin.alpha; opposite rudder or the stick forward of neutral lets it die away. Works inverted too.
  _spin(dt, env) {
    const fm = this.fm, sp = fm.spec.spin; if (!sp) return;
    const [x, y, z, w] = fm.q, wd = env.wind || [0, 0, 0], v = [0, 1, 2].map((i) => fm.vel[i] - (wd[i] || 0)), V = Math.hypot(...v) || 1;
    const tx = 2 * (z * v[1] - y * v[2]), ty = 2 * (x * v[2] - z * v[0]), tz = 2 * (y * v[0] - x * v[1]); // world -> body
    const b = [v[0] + w * tx + z * ty - y * tz, v[1] + w * ty + x * tz - z * tx, v[2] + w * tz + y * tx - x * ty].map((q) => q / V), a = Math.atan2(-b[1], -b[2]), inv = a < 0 ? -1 : 1;
    const wings = fm.surfaces.filter((s) => s.side && !s.detached), st = wings.reduce((q, s) => q + s.stalled, 0) / Math.max(1, wings.length), stick = clamp((fm.surf.elevator || 0) * inv, -1, 1), rud = fm.surf.rudder || 0; // rud > 0 = right
    const free = fm.onGround || fm.crashed || V > 75 || Math.abs(b[2]) < 0.3; let s = this.spin || (this.spin = { k: 0, dir: 0 });
    if (!free && s.k < 0.05 && st > 0.35 && stick > 0.45 && Math.abs(rud) > 0.35) s.dir = Math.sign(rud);
    const pro = !free && s.dir && st > 0.2 && stick > 0.25 && rud * s.dir > -0.15, grow = pro && st > 0.35 && stick > 0.45 && rud * s.dir > 0.3;
    s.k = clamp(s.k + (grow ? 1 / 2.6 : pro ? 0 : free ? -2 : -(0.08 + 0.1 * Math.max(0, -rud * s.dir) + 0.08 * Math.max(0, 0.2 - stick))) * dt, 0, 1);
    if (s.k <= 0) { if (fm.extMoment) fm.extMoment = fm.ext = null; return; }
    const I = fm._inertia || fm.spec.inertia, k = pro ? s.k : Math.min(s.k, clamp((s.k - 0.2) / 0.3, 0, 1)), W = sp.rate * s.dir * inv, dn = [-2 * (x * y + w * z), -(1 - 2 * (x * x + z * z)), -2 * (y * z - w * x)], ax = b.map((q, i) => 0.4 * q + 0.6 * dn[i]), al = Math.hypot(...ax) || 1, wt = ax.map((q) => (q / al) * W), M = [0, 1, 2].map((i) => I[i] * (wt[i] - fm.w[i]) * 2.6 * k * (1 + 3 * Math.max(0, -rud * s.dir))); // the fin sits in the wake of the stalled tail: opposite rudder needs about a turn to stop it
    M[0] += I[0] * clamp((sp.alpha * Math.PI / 180 - Math.abs(a)) * inv * 11, -7, 7) * k * Math.max(clamp(stick, 0, 1), 0.9 * k);
    fm.extMoment = M;
    const over = V * V * Math.exp(-fm.pos[1] / 9300) / (sp.ias * sp.ias) - 1; // both wings stalled deep: the descent settles at spec.spin.ias
    fm.ext = over > 0 ? [{ f: v.map((q) => (-q / V) * (fm.spec.mass + (fm.massDelta || 0)) * 9.81 * Math.min(1.5, over) * k), p: [0, 0, 0] }] : null;
  }

  readouts(env = {}) {
    const r = super.readouts(env), e = this.main;
    Object.assign(r, { fuelFlowPph: [e.ff], thrust: [e.thrust], thrustLbs: [e.thrust / 4.44822], engines: [r.engines[0]], singleEngine: true, turboprop: true, np: e.np, npPct: (100 * e.np) / TP.npGov, torque: e.trq, tot: e.itt, ng: e.ng, shp: e.hp, thrustPct: e.trq, rpm: e.np });
    for (const k of ['ign2', 'start2', 'oilPress2']) r.annunciators[k] = false;
    r.annunciators.lowFuelL = r.powered && r.fuelLeftLbs < 44; r.annunciators.lowFuelR = r.powered && r.fuelRightLbs < 44; // 20 kg a side
    return r;
  }
}
