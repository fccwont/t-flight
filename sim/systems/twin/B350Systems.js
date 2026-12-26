// King Air 350 systems: JetSystems (radios, autopilot, instruments, gear, buses) with two PT6A-60A turboprops, main and
// auxiliary tanks per wing, electric flaps, an electrically driven hydraulic pack for the gear, cabin pressure, ice
// protection and autofeather. Same API as JetSystems / PistonTwinSystems (split levers, both-engine levers).
//
// Extra state: engine1|2.{prop, cond, pump, autoIgn} (cond = condition lever: 0 cut-off, 0.4 low idle, 0.9 high idle;
//   engineN.fuel mirrors it), engine.{prop, levers, autofeather, propSync}, ice.{vaneL, vaneR, wshldL, wshldR, prop, surface,
//   ventL, ventR, stall, brake, pitotL, pitotR}, fuel.{auxL, auxR, crossfeed}, env.{bleedL, bleedR, dump}, electrical.ext,
//   lights.{landingL, landingR, ice, recog, tail}.
// Extra readouts: twinTurboprop, rpmEach, torqueFt [ft-lb], torqueEach [%], hpEach, itt, ng, fuelFlowPph, feather, cabin.
import { clamp, approach, lag } from '../util.js';
import { JetSystems } from '../jet/JetSystems.js';
import { JetFuel } from '../jet/fuel.js';
import { PT6Engine, CUTOFF_GATE } from './pt6Engine.js';

const JET_A = 6.7, FT = 3.28084, LOW_FUEL = 300; // lb/gal; lb per side
const psia = (ft) => 14.696 * Math.pow(Math.max(0.05, 1 - 6.8756e-6 * ft), 5.2559), ftOf = (p) => (1 - Math.pow(p / 14.696, 1 / 5.2559)) / 6.8756e-6;
const MAX_DIFF = 6.5;

// main tanks 190 gal a side; the auxiliary tanks (79.5 gal a side) are pumped into them unless their transfer is off
class KingFuel extends JetFuel {
  constructor(lbs) { super(lbs); this.wingCap = this.sideCap * (190 / 269.5); this.tipCap = this.sideCap - this.wingCap; this.hold = [false, false]; }
  available(i, x) { return this.wing[this.source(i, x)] > 0.05 || (x && this.wing[1 - this.source(i, x)] > 0.05) || (!this.hold[i] && this.tip[i] > 0.05); }
  update(dt, pph, x) {
    const held = this.tip.map((t, i) => (this.hold[i] ? t : 0));
    held.forEach((t, i) => { if (t) this.tip[i] = 0; });
    super.update(dt, pph, x);
    held.forEach((t, i) => { if (t) this.tip[i] += t; });
  }
}

export class B350Systems extends JetSystems {
  reset(mode = 'cold') {
    if (!this._twin) {
      this._twin = this.twinTurboprop = true;
      this.eng = this.engines = [new PT6Engine(this.fm.spec.pt6), new PT6Engine(this.fm.spec.pt6)];
      this.fuel = new KingFuel(this.fuel.totalCap);
    }
    super.reset(mode);
  }

  _applyPending(atReset = false) {
    const st = this.state, mode = this._pending?.mode, hot = !!mode && mode !== 'cold', air = mode === 'air';
    if (atReset || st.engine1.prop === undefined) {
      Object.assign(st.engine, { prop: air ? 0.35 : 1, levers: null, autofeather: hot && !air, propSync: air });
      for (const k of ['engine1', 'engine2']) Object.assign(st[k], { prop: st.engine.prop, cond: hot ? 0.4 : 0, pump: false, autoIgn: hot && !air });
      st.ice = { vaneL: false, vaneR: false, wshldL: false, wshldR: false, prop: false, surface: false, ventL: false, ventR: false, stall: hot, brake: false, pitotL: air, pitotR: air };
      st.pitotHeat = air;
      st.env = { bleedL: hot, bleedR: hot, dump: false };
      Object.assign(st.fuel, { auxL: true, auxR: true });
      st.electrical.ext = false;
      Object.assign(st.lights, { landingL: false, landingR: false, ice: false, recog: air, tail: false });
      this.fm.controls.rudderTrim = this.fm.controls.aileronTrim = 0;
      this.cabin = null; this.vsC = 0; this.boot = 0; this.vane = [0, 0]; this.spinDown = 0;
    }
    this._ctl();
    super._applyPending(atReset);
    st.lights.landingL = st.lights.landingR = !!st.lights.landing;
  }

  _ctl() {
    const st = this.state;
    this.eng.forEach((e, i) => {
      const s = st['engine' + (i + 1)];
      s.fuel = (s.cond ?? 0) > CUTOFF_GATE;
      Object.assign(e.ctl, { prop: s.prop ?? 1, cond: s.cond ?? 0, vane: !!(i ? st.ice?.vaneR : st.ice?.vaneL) });
    });
  }

  _cruiseLever(c) {
    const S = this.fm.spec.ref.area, m = this.fm.spec.mass + (this.fm.massDelta || 0), q = Math.max(c.qbar, 900), CL = (m * 9.81) / (q * S), D = q * (0.80 + (CL * CL * S) / (Math.PI * 0.78 * 10.8));
    const e = this.eng[0]; let lo = 0, hi = 1;
    for (let i = 0; i < 9; i++) { const t = (lo + hi) / 2; e.setSteady(t, c); if (e.thrust * 2 < D) lo = t; else hi = t; }
    return clamp(lo, 0.1, 1);
  }

  set(path, value) {
    const st = this.state, L = st.lights;
    if (path === 'engine.prop' || path === 'engine.cond') {
      const k = path.slice(7), v = clamp(+value || 0, 0, 1);
      if (k === 'prop') st.engine.prop = v;
      st.engine1[k] = st.engine2[k] = v; this._ctl(); this._userSet.add(path);
      return;
    }
    let m = /^engine([12])\.(prop|cond)$/.exec(path);
    if (m) { st['engine' + m[1]][m[2]] = clamp(+value || 0, 0, 1); st.engine.prop = (st.engine1.prop + st.engine2.prop) / 2; this._ctl(); return; }
    m = /^engine([12])\.fuel$/.exec(path);
    if (m) { st['engine' + m[1]].cond = value ? Math.max(0.4, st['engine' + m[1]].cond) : 0; this._ctl(); return; }
    m = /^engine([12])\.throttle$/.exec(path);
    if (m) {
      const t = this.fm.controls.throttle, V = st.engine.levers || [t, t];
      V[m[1] - 1] = clamp(+value || 0, 0, 1);
      this.fm.controls.throttle = st.engine.throttle = (V[0] + V[1]) / 2;
      st.engine.levers = V; this._levThr = this.fm.controls.throttle;
      return;
    }
    if (path === 'lights.landing') L.landingL = L.landingR = !!value;
    if (path === 'lights.landingL' || path === 'lights.landingR') { L[path.slice(7)] = !!value; L.landing = L.landingL || L.landingR; return; }
    if (path === 'pitotHeat') st.ice.pitotL = st.ice.pitotR = !!value;
    if (path === 'ice.pitotL' || path === 'ice.pitotR') { st.ice[path.slice(4)] = !!value; st.pitotHeat = st.ice.pitotL || st.ice.pitotR; return; }
    if (path === 'electrical.ext' && value && !this._parked()) return; // ground cart only when parked
    super.set(path, value);
  }
  adjust(path, d) { return /^engine[12]?\.(prop|cond)$/.test(path) ? this.set(path, (this.get(path) ?? this.state.engine1.cond ?? 0) + d) : super.adjust(path, d); }
  throttleOf(i) { const L = this.state.engine.levers; return L ? L[i] : this.fm.controls.throttle; }
  _parked() { return this._wow() && Math.hypot(...this.fm.vel) < 1; }

  _loads() {
    const st = this.state, i = st.ice || {}, L = st.lights;
    return super._loads() + (i.prop ? 26 : 0) + 22 * (+!!i.wshldL + +!!i.wshldR) + 4 * (+!!i.ventL + +!!i.ventR + +!!i.stall) + (L.ice ? 4 : 0) + (L.recog ? 12 : 0) + (L.tail ? 6 : 0) + 6 * (+!!st.engine1.pump + +!!st.engine2.pump) + 30;
  }

  _writeOutputs() {
    super._writeOutputs();
    const fm = this.fm, E = this.eng;
    if (!E[0].ctl) return;
    fm.rpm = (E[0].np + E[1].np) / 2;
    fm.propRpm = [E[0].np, E[1].np];
    fm.enginePower = fm.crashed ? 0 : (E[0].hp + E[1].hp) / 2 / E[0].c.hp;
  }

  update(dt, env = {}) {
    if (!(dt > 0)) return;
    const st = this.state, fm = this.fm, E = this.eng;
    // the pair of power levers moved together (keyboard, autopilot): split levers follow the change
    const L = st.engine.levers;
    if (L && Math.abs(fm.controls.throttle - (this._levThr ?? fm.controls.throttle)) > 1e-4) {
      const d = fm.controls.throttle - this._levThr;
      if (fm.controls.throttle <= 0.001) L[0] = L[1] = 0; else { L[0] = clamp(L[0] + d, 0, 1); L[1] = clamp(L[1] + d, 0, 1); }
      this._levThr = fm.controls.throttle;
      if (Math.abs(L[0] - L[1]) < 0.004) st.engine.levers = null;
    }
    fm.controls.speedbrake = 0;
    if (st.engine.reverse > 0 && !this._wow()) st.engine.reverse = 0;
    if (st.electrical.ext && !this._parked()) st.electrical.ext = false;
    this.extPower = !!st.electrical.ext;
    st.hydraulics.auxPump = this._gearPosArr().some((p) => Math.abs(p - (fm.controls.gear >= 0.5 ? 1 : 0)) > 0.01) || this.hyd < 1200;
    this.fuel.hold = [!st.fuel.auxL, !st.fuel.auxR];
    this._ctl();
    // automatic ignition: armed, and the torque falls below ~700 ft-lb with the engine turning
    const user = [st.engine1.ign, st.engine2.ign];
    E.forEach((e, i) => { const s = st['engine' + (i + 1)]; if (s.autoIgn && s.fuel && e.trqFt < 700 && e.ng > 12 && !this._wow()) s.ign = true; });
    // autofeather: armed, both power levers well forward, one engine without torque while the other pulls
    const levs = [this.throttleOf(0), this.throttleOf(1)];
    this.afArmed = [0, 1].map((i) => !!st.engine.autofeather && !!this.powered && levs[0] > 0.6 && levs[1] > 0.6 && E[1 - i].trqFt > 1200 && !E[1 - i].afFired);
    E.forEach((e, i) => { if (this.afArmed[i] && E[i].trqFt < 260 && !e.starter) e.afFired = true; else if (e.afFired && (e.lit || !st.engine.autofeather || levs[i] < 0.1)) e.afFired = false; });
    super.update(dt, env);
    st.engine1.ign = user[0]; st.engine2.ign = user[1];
    fm.flapMotor = this.powered; // electric flap motor, electrically driven hydraulic pack
    fm.hydraulics = this.powered;
    // ice vanes extend: a little intake drag; fuselage deck angle etc. unchanged
    [st.ice.vaneL, st.ice.vaneR].forEach((v, i) => { this.vane[i] = approach(this.vane[i], this.powered && v ? 1 : 0, dt / 15); });
    fm.extraCdA = 0.02 * (this.vane[0] + this.vane[1]);
    if (st.ice.surface) { this.boot += dt; if (this.boot > 12) { this.boot = 0; st.ice.surface = false; } } else this.boot = 0; // one inflation cycle, the switch springs back
    this._cabin(dt);
  }

  // cabin altitude: field elevation on the ground, then as low as 6.5 psi allows, limited to ~600 ft/min
  _cabin(dt) {
    const alt = this.pressureAlt ?? this.fm.pos[1] * FT, st = this.state, E = this.eng;
    if (this.cabin == null) this.cabin = this._wow() ? alt : Math.min(alt, Math.max(0, ftOf(psia(alt) + MAX_DIFF * 0.95)));
    const bleed = (st.env.bleedL && E[0].ng > 55) || (st.env.bleedR && E[1].ng > 55), seal = bleed && !st.env.dump && !this._wow() && !this.fm.crashed;
    const lo = ftOf(psia(alt) + MAX_DIFF), want = seal ? Math.min(alt, Math.max(lo, Math.min(alt, 500))) : alt, rate = seal ? 600 : st.env.dump || this._wow() ? 6000 : 1500, was = this.cabin;
    this.cabin = approach(this.cabin, want, (rate / 60) * dt);
    if (seal && this.cabin < lo) this.cabin = lo;
    this.vsC = lag(this.vsC, ((this.cabin - was) / dt) * 60, 0.8, dt);
    this.diff = Math.max(0, psia(this.cabin) - psia(alt));
  }

  readouts(env = {}) {
    const r = super.readouts(env), E = this.eng, F = this.fuel, st = this.state, P = this.powered, pw = (v) => (P ? v : 0), L = F.side(0), R = F.side(1);
    const each = (f) => [f(E[0]), f(E[1])];
    Object.assign(r, {
      twinTurboprop: true, rpm: (E[0].np + E[1].np) / 2, rpmEach: each((e) => e.np), torqueFt: each((e) => e.trqFt), torqueEach: each((e) => (100 * e.trqFt) / 3244), hpEach: each((e) => e.hp),
      torque: (E[0].trqFt + E[1].trqFt) / 64.88, np: (E[0].np + E[1].np) / 2, ng: each((e) => e.ng), feather: each((e) => e.feather), oilPressEach: each((e) => pw(e.oilPress)), ignEach: each((e) => e.ignOn),
      fuelTotalGal: (L + R) / JET_A, fuelCapGal: F.totalCap / JET_A, fuelFlowEach: each((e) => pw(e.ff)),
      cabinAlt: this.cabin ?? 0, cabinVs: this.vsC, cabinDiff: this.diff || 0, propAmps: P && st.ice.prop ? 24 + 2 * Math.sin(this.t * 0.7) : 0,
      reverse: (E[0].rev + E[1].rev) / 2, autofeather: this.afArmed || [false, false], vane: this.vane,
      suction: Math.max(...E.map((e) => clamp(e.ng / 60, 0, 1))) * 5,
    });
    const a = r.annunciators, door = !!this.doorOpen, W = (v) => !!P && !!v;
    Object.assign(a, { lowFuelL: W(L < LOW_FUEL), lowFuelR: W(R < LOW_FUEL), fuelImbalance: W(Math.abs(L - R) > 300), hydPress: false });
    // annunciator panel of the glare shield, "row column" of the FlightGear panel
    const lite = (i) => W(E[i].ignOn);
    r.warn = {
      '01': W(!r.genOnline[0]), '05': W(!r.genOnline[1]), '02': W(st.ice.vaneL && this.vane[0] < 0.98), '04': W(st.ice.vaneR && this.vane[1] < 0.98), '03': W(st.gear.handle === 'DOWN' && Math.min(st.engine1.prop, st.engine2.prop) < 0.95),
      12: W(door), 13: W(st.engine.propSync), 14: W(this.extPower), 23: W(this.elec.batteryAmps > 20), 24: false,
      31: W(this.afArmed?.[0]), 35: W(this.afArmed?.[1]), 32: false, 33: W(st.fuel.crossfeed), 34: false,
      41: W(this.vane[0] > 0.98), 45: W(this.vane[1] > 0.98), 42: W(st.ice.brake), 43: W(st.lights.landing), 44: false,
      51: lite(0), 55: lite(1), 52: W(!st.env.bleedL), 54: W(!st.env.bleedR), 53: W(st.lights.landing && (this.fm.gearPos ?? 1) < 0.5),
    };
    return r;
  }
}
