// Cessna 402C systems: JetSystems (radios, autopilot, instruments, gear, buses) with two turbocharged piston engines and
// constant-speed feathering propellers instead of turbofans, avgas (6.0 lb/gal) in two wing tanks, two 28 V alternators,
// electric flaps, engine-driven hydraulic pumps for the gear. Same API as JetSystems.
//
// Extra state: engine.mixture / engine.prop (both levers), engine1|2.{mixture, prop, magL, magR, pump, fuel}
//   (fuel = fuel selector on its own tank), fuel.crossfeed, engine.levers [left, right] = split throttles.
// Extra readouts: pistonTwin, rpmEach, mapEach, hpEach, egtEach (F), chtEach (F), oilPress, fuelFlowPph, feather.
import { clamp, cToF } from '../util.js';
import { JetSystems } from '../jet/JetSystems.js';
import { PistonEngine } from './pistonEngine.js';

export const AVGAS = 6.0; // lb / US gal
const LOW_FUEL = 60; // lb per side

export class PistonTwinSystems extends JetSystems {
  reset(mode = 'cold') {
    if (!this._twin) {
      this._twin = true;
      const D = this.fm.spec?.propDiameter || 1.94;
      this.eng = this.engines = [new PistonEngine(D, this.fm.spec?.pistonEngine), new PistonEngine(D, this.fm.spec?.pistonEngine)];
      const F = this.fuel; // one integral tank per wing, no tip tanks
      F.wingCap = F.sideCap; F.tipCap = 0;
    }
    super.reset(mode);
  }

  // engine controls need their state before JetSystems puts the engines into a steady condition
  _applyPending(atReset = false) {
    const st = this.state, hot = this._pending && this._pending.mode !== 'cold';
    if (atReset || st.engine1.prop === undefined) {
      st.engine.mixture = hot ? (this._pending.mode === 'air' ? 0.72 : 1) : 0;
      st.engine.prop = hot && this._pending.mode === 'air' ? this._propLever(2450) : 1;
      st.engine.levers = null;
      for (const k of ['engine1', 'engine2']) Object.assign(st[k], { mixture: st.engine.mixture, prop: st.engine.prop, magL: hot, magR: hot, pump: false });
    }
    this._ctl();
    super._applyPending(atReset);
  }

  _propLever(rpm) { const q = this.eng[0].pe; return q.featherGate + (1 - q.featherGate) * clamp((rpm - q.rpmGovMin) / (q.rpmMax - q.rpmGovMin), 0, 1); }

  _ctl() {
    const st = this.state;
    this.eng.forEach((e, i) => {
      const s = st['engine' + (i + 1)], c = e.ctl;
      c.mixture = s.mixture ?? 0; c.prop = s.prop ?? 1; c.magL = !!s.magL; c.magR = !!s.magR; c.pump = !!s.pump && !!this.powered;
      if (s.cowl !== undefined) c.cowl = s.cowl; // cowl flaps (Baron 58)
    });
  }

  _cruiseLever(c) {
    const spec = this.fm.spec, S = spec.ref.area, m = spec.mass + (this.fm.massDelta || 0);
    const q = Math.max(c.qbar, 600), CL = (m * 9.81) / (q * S), D = q * (0.6 + (CL * CL * S) / (Math.PI * 0.75 * 8.6));
    const e = this.eng[0];
    let lo = 0, hi = 1;
    for (let i = 0; i < 9; i++) { const t = (lo + hi) / 2; e.setSteady(t, c); if (e.thrust * 2 < D) lo = t; else hi = t; }
    return clamp(lo, 0.1, 1);
  }

  _syncFuelState() {
    super._syncFuelState();
    const s = this.state.fuel;
    s.left = s.leftLbs / AVGAS; s.right = s.rightLbs / AVGAS;
  }

  set(path, value) {
    const st = this.state;
    if (path === 'engine.mixture' || path === 'engine.prop') {
      const k = path.slice(7), v = clamp(+value || 0, 0, 1);
      st.engine[k] = st.engine1[k] = st.engine2[k] = v;
      this._userSet.add(path);
      return;
    }
    const m = /^engine([12])\.(mixture|prop)$/.exec(path);
    if (m) {
      st['engine' + m[1]][m[2]] = clamp(+value || 0, 0, 1);
      st.engine[m[2]] = (st.engine1[m[2]] + st.engine2[m[2]]) / 2;
      return;
    }
    if (path === 'engine.reverse') return;
    if (path === 'engine1.throttle' || path === 'engine2.throttle') {
      const t = this.fm.controls.throttle, L = st.engine.levers || [t, t];
      L[path === 'engine1.throttle' ? 0 : 1] = clamp(+value || 0, 0, 1);
      this.fm.controls.throttle = st.engine.throttle = (L[0] + L[1]) / 2;
      st.engine.levers = L; this._levThr = this.fm.controls.throttle;
      return;
    }
    if (path === 'fuel.left' || path === 'fuel.right') return super.set(path + 'Lbs', (+value || 0) * AVGAS);
    super.set(path, value);
  }
  toggle(path) {
    if (path === 'engine.reverse') return;
    return super.toggle(path);
  }
  adjust(path, d) {
    if (/^engine[12]?\.(mixture|prop)$/.test(path)) return this.set(path, (this.get(path) ?? 0) + d);
    return super.adjust(path, d);
  }
  throttleOf(i) { const L = this.state.engine.levers; return L ? L[i] : this.fm.controls.throttle; }

  _writeOutputs() {
    super._writeOutputs();
    const fm = this.fm, E = this.eng;
    fm.rpm = (E[0].rpm + E[1].rpm) / 2;
    fm.propRpm = [E[0].rpm, E[1].rpm];
    fm.enginePower = fm.crashed ? 0 : (E[0].bhpFrac + E[1].bhpFrac) / 2;
  }

  update(dt, env = {}) {
    if (!(dt > 0)) return;
    const st = this.state, fm = this.fm;
    // the pair of throttles moved together (keyboard, autopilot, trim-in): split levers follow the change
    const L = st.engine.levers;
    if (L && Math.abs(fm.controls.throttle - (this._levThr ?? fm.controls.throttle)) > 1e-4) {
      const d = fm.controls.throttle - this._levThr;
      if (fm.controls.throttle <= 0.001) L[0] = L[1] = 0;
      else { L[0] = clamp(L[0] + d, 0, 1); L[1] = clamp(L[1] + d, 0, 1); }
      this._levThr = fm.controls.throttle;
      if (Math.abs(L[0] - L[1]) < 0.004) st.engine.levers = null;
    }
    st.engine.reverse = 0; fm.controls.speedbrake = 0; // (no reversers, no spoilers: the approach assistant asks for them)
    this._ctl();
    super.update(dt, env);
    fm.flapMotor = this.powered; // electric flaps
    if (fm.spec?.electricGear) fm.hydraulics = this.powered; // Baron 58: electric gear motor
  }

  readouts(env = {}) {
    const r = super.readouts(env), E = this.eng, F = this.fuel, st = this.state, P = this.powered, pw = (v) => (P ? v : 0);
    const oil = [pw(E[0].oilPress), pw(E[1].oilPress)], L = F.side(0), R = F.side(1);
    const suction = Math.max(...E.map((e) => clamp(e.rpm / 1100, 0, 1))) * 5;
    Object.assign(r, {
      pistonTwin: true,
      rpm: (E[0].rpm + E[1].rpm) / 2, rpmEach: [E[0].rpm, E[1].rpm], map: (E[0].map + E[1].map) / 2, mapEach: [E[0].map, E[1].map],
      hpEach: [E[0].hp, E[1].hp], egtEach: [E[0].egtF, E[1].egtF], chtEach: [E[0].chtF, E[1].chtF], feather: [E[0].feather, E[1].feather],
      egt: pw((E[0].egtF + E[1].egtF) / 2), cht: pw((E[0].chtF + E[1].chtF) / 2),
      oilTemp: pw(cToF((E[0].oilTempC + E[1].oilTempC) / 2)), oilPressEach: oil,
      fuelFlow: pw((E[0].ff + E[1].ff) / AVGAS), fuelFlowEach: [pw(E[0].ff / AVGAS), pw(E[1].ff / AVGAS)],
      fuelLeft: pw(L / AVGAS), fuelRight: pw(R / AVGAS), fuelTotalGal: (L + R) / AVGAS, fuelCapGal: F.totalCap / AVGAS,
      fuelPressure: pw(Math.max(E[0].ff, E[1].ff) > 5 ? 12 : 0),
      engineRough: E[0].rough || E[1].rough, mixturePhi: 1, suction,
      reverse: 0, reverserPos: null,
      overspeed: this.iasInd > this.v.vmo + 1, stickShaker: this.stickShaker,
    });
    const a = r.annunciators, low = E.map((e) => e.oilPress < e.pe.oilLow);
    Object.assign(a, {
      oilPress: P && (low[0] || low[1]), oilPress1: P && low[0], oilPress2: P && low[1],
      lowFuelL: P && L < LOW_FUEL, lowFuelR: P && R < LOW_FUEL, fuelImbalance: P && Math.abs(L - R) > 120, rev1: false, rev2: false,
    });
    r.raw.fuelLeft = L / AVGAS; r.raw.fuelRight = R / AVGAS;
    return r;
  }
}
