// Mudry / Apex CAP 10 C: PistonSingleSystems with what the light tourers do not have: a front and a rear tank of different size
// behind one selector (only the front one feeds in inverted flight), a starter button under the magneto key, electric horizon /
// turn-and-bank / directional switches, the AEROBATICS switch that stops the trim and flap motors, a smoke system, breakers that
// really cut their consumer, a digital accelerometer and a chronometer.
// Tanks: 'LEFT' = front (72 L), 'RIGHT' = rear (78 L), 'OFF' = closed.
// State added: horizon, turnBank, dirGyro, acro, smoke, warnDim 0..1, lampTest, cb { name: true = in }, gMax, gMin,
// chrono { on, run, t }, acc { page }.
import { clamp, approach } from '../util.js';
import { PistonSingleSystems, AVGAS } from './PistonSingleSystems.js';
import { TurbopropSystems } from '../jet/TurbopropSystems.js';

const LITRE = AVGAS / 3.78541; // lb per litre of avgas
const spinModel = TurbopropSystems.prototype._spin; // developed spin from spec.spin (written for the G 120TP)

export class CAP10Systems extends PistonSingleSystems {
  constructor(fm, world) {
    super(fm, world);
    const F = this.fuel, cap = fm.spec.fuelTanks;
    F.cap = cap; F.totalCap = cap[0] + cap[1];
    F.setSide = (i, lbs) => { F.wing[i] = clamp(+lbs || 0, 0, cap[i]); F.tip[i] = 0; };
    F.reset = (lbs) => { const t = clamp(+lbs || 0, 0, F.totalCap); F.setSide(0, t); F.setSide(1, t - F.wing[0]); F.used = 0; }; // front tank first
    F.available = () => { const s = F.source(); return F.wing[s] > 0.05 && !(s === 1 && this.negT > 2); };
    this.cap10 = true;
    this.reset('cold');
  }

  reset(mode) {
    super.reset(mode);
    this.spin = null; this.fm.extMoment = this.fm.ext = null; this.negT = 0; this.primed = 0; this._crank = 0; this._trimFree = true;
  }

  _applyPending(atReset = false) {
    const st = this.state, hot = !!this._pending && this._pending.mode !== 'cold';
    if (atReset || st.cb === undefined) {
      Object.assign(st, { horizon: hot, turnBank: hot, dirGyro: hot, acro: false, smoke: false, warnDim: 1, lampTest: false, cb: {}, gMax: 1, gMin: 1, chrono: { on: hot, run: false, t: 0 }, acc: { page: 0 } });
      st.lights.beacon = st.lights.taxi = false; this.horizonRun = +hot; // with the engine running the gyro is up
    }
    super._applyPending(atReset);
  }

  cb(n) { return this.state.cb?.[n] !== false; }

  set(path, value) {
    const st = this.state;
    if (path === 'lights.beacon' || path === 'lights.taxi') return; // not fitted
    if (path === 'warnDim') { st.warnDim = clamp(+value || 0, 0, 1); return; }
    super.set(path, value);
  }
  toggle(path) {
    const st = this.state;
    if (path.startsWith('cb.')) { const n = path.slice(3); st.cb[n] = !this.cb(n); return; }
    if (path === 'chrono.on') { const c = st.chrono; c.on = !c.on; if (!c.on) { c.run = false; c.t = 0; } return; }
    return super.toggle(path);
  }
  press(b) {
    const st = this.state;
    // starter button: cranks whatever the key says (no spark with the magnetos off), until the engine runs or 4 s
    if (/^engine[12]?\.start$/.test(b)) { if (this.cb('starter') && !this.main.running) { this._start(0); this._crank = 4; } return; }
    if (b === 'gmeter.reset') { st.gMax = st.gMin = 1; return; }
    if (b === 'chrono.start') { if (st.chrono.on) st.chrono.run = true; return; }
    if (b === 'chrono.stop') { st.chrono.run = false; return; }
    if (b === 'chrono.reset') { st.chrono.t = 0; return; }
    return super.press(b);
  }

  _ctl() {
    super._ctl(); const c = this.main?.ctl; if (!c) return;
    if (!this.cb('pump')) c.pump = false;
    // the primed charge fires with the mixture still at cut-off (flight manual start); it burns off in 3 s unless the lever follows
    if (c.mixture < 0.03 && this.main.prime > 0.5 && (this.main.starter || this.primed > 0)) c.mixture = 0.7;
  }

  update(dt, env = {}) {
    if (!(dt > 0)) return;
    const st = this.state, fm = this.fm, e = this.main, was = e.lit;
    if (this._crank > 0) { this._crank -= dt; if (this._crank <= 0 || e.running) { this._crank = 0; e.starter = false; } }
    this.primed = Math.max(0, this.primed - dt);
    const g = this.cache?.ins?.gload ?? 1;
    this.negT = g < -0.1 ? this.negT + dt : Math.max(0, this.negT - dt * 2);
    spinModel.call(this, dt, env);
    // a pulled breaker takes its consumer off the bus while the switch stays where it is
    const keep = [], cut = (o, k, n) => { if (o[k] && !this.cb(n)) { keep.push([o, k]); o[k] = false; } };
    cut(st.electrical, 'gen1', 'alternator'); cut(st.electrical, 'gen1', 'exciter'); cut(st.electrical, 'battery', 'battery'); cut(st.electrical, 'avionics', 'avionics');
    cut(st, 'pitotHeat', 'pitot'); cut(st.lights, 'nav', 'nav'); cut(st.lights, 'strobe', 'strobe'); cut(st.lights, 'landing', 'landing');
    super.update(dt, env);
    for (const [o, k] of keep) o[k] = true;
    if (e.lit && !was) this.primed = 3;
    // the AEROBATICS position of the switch isolates the trim and flap motors
    const motors = this.powered && !st.acro;
    fm.flapMotor = motors && this.cb('flaps');
    if ((motors && this.cb('trim')) || this._trimFree) this._trim = fm.controls.trim || 0; else fm.controls.trim = this._trim;
    this._trimFree = false;
    if (st.chrono.run && this.powered) st.chrono.t += dt;
    if (!fm.crashed && Number.isFinite(g) && this.t > 1) { st.gMax = Math.max(st.gMax, g); st.gMin = Math.min(st.gMin, g); }
    this.smokeOn = !!(st.smoke && this.powered && this.cb('smoke') && e.running);
    this.horizonRun = approach(this.horizonRun ?? 0, st.horizon && this.powered && this.cb('horizon') ? 1 : 0, dt / (st.horizon && this.powered ? 14 : 90));
  }

  // annunciator strip: each lamp 0..1; low fuel flashes at 15 L and burns steady at 10 L
  lamps() {
    const st = this.state, P = this.powered && this.cb('warning'), e = this.main, L = (i) => this.fuel.side(i) / LITRE, t = this.t, low = (i) => { const l = L(i); return l <= 10 ? 1 : l <= 15 ? (t % 1 < 0.5 ? 1 : 0) : 0; };
    const o = { master: 1, pump: st.engine.pump && this.cb('pump') ? 1 : 0, oil: e.oilPress < 20 ? 1 : 0, front: low(0), rear: low(1), blank: 0 };
    for (const k in o) o[k] = P ? Math.max(o[k], st.lampTest ? 1 : 0) : 0;
    return o;
  }

  readouts(env = {}) {
    const r = super.readouts(env), st = this.state, F = this.fuel, P = this.powered, a = r.annunciators;
    Object.assign(r, { cap10: true, gMax: st.gMax, gMin: st.gMin, fuelFrontL: F.side(0) / LITRE, fuelRearL: F.side(1) / LITRE, fuelCapGal: F.totalCap / AVGAS, lamps: this.lamps(), smoke: !!this.smokeOn, horizonRun: this.horizonRun || 0 });
    const gauges = P && this.cb('gauges');
    Object.assign(r, { egt: gauges ? r.egt : 0, cht: gauges ? r.cht : 0, oilTemp: gauges ? r.oilTemp : 0, oilPress: gauges ? r.oilPress : 0, gaugesOn: gauges, fuelGauges: P && this.cb('fuel') });
    if (!P || !this.cb('stall')) r.stallWarning = false;
    // tandem tanks: no left / right imbalance; the empty tank matters only when it is the selected one
    a.fuelImbalance = false; a.lowFuelL = P && F.side(0) / LITRE <= 15 && st.fuel.selector !== 'RIGHT'; a.lowFuelR = P && F.side(1) / LITRE <= 15 && st.fuel.selector === 'RIGHT';
    a.masterCaution = !!(a.gen1 || a.lowFuelL || a.lowFuelR || a.lowVolts);
    return r;
  }
}
