// Grob G 115E Tutor: PistonSingleSystems with what the light tourers do not have: a separate propeller lever, a fuel selector
// with BOTH, the fuel cock behind it, a starter button beside the magneto key, a three-way strobe switch (red / off / white),
// circuit breakers that really cut their consumer, an accelerometer with min / max pointers.
// State added: engine.prop 0..1, fuel.cock, strobeSel -1 | 0 | 1, cb { name: true = in }, gMax, gMin, mute.
import { clamp } from '../util.js';
import { PistonSingleSystems } from './PistonSingleSystems.js';

const SEL = ['LEFT', 'BOTH', 'RIGHT'];

export class TutorSystems extends PistonSingleSystems {
  constructor(fm, world) {
    super(fm, world);
    this.tutor = true;
    const g = fm.spec.engines[0].piston.gov;
    this.main.govRpm = () => g[0] + (g[2] - g[0]) * clamp(this.state.engine.prop ?? 1, 0, 1);
    this.fuel.source = () => { const s = this.state?.fuel.selector, F = this.fuel; return s === 'RIGHT' ? 1 : s === 'LEFT' ? 0 : F.side(0) >= F.side(1) ? 0 : 1; };
    this.reset('cold');
  }

  _applyPending(atReset = false) {
    const st = this.state, hot = this._pending && this._pending.mode !== 'cold';
    if (atReset || st.engine.prop === undefined) {
      st.engine.prop = this._pending?.mode === 'air' ? 0.67 : 1;
      st.fuel.cock = hot; st.strobeSel = hot ? 1 : 0; st.cb = {}; st.gMax = 1; st.gMin = 1; st.mute = false;
    }
    super._applyPending(atReset);
    if (atReset) { st.fuel.selector = 'BOTH'; this._syncSel(); }
  }

  // the engine gets fuel only with the cock open
  _syncSel() { const st = this.state; st.engine1.fuel = st.engine2.fuel = !!st.fuel.cock; st.fuel.crossfeed = false; }
  cb(n) { return this.state.cb?.[n] !== false; }

  set(path, value) {
    const st = this.state;
    if (path.startsWith('engine2.')) path = path.replace('engine2', 'engine1');
    if (path === 'engine.prop') { st.engine.prop = clamp(+value || 0, 0, 1); return; }
    if (path === 'fuel.selector') { const v = String(value).toUpperCase(); if (SEL.includes(v)) st.fuel.selector = v; return; }
    if (path === 'fuel.cock' || path === 'engine1.fuel') { st.fuel.cock = !!value; this._syncSel(); return; }
    if (path === 'strobeSel') { st.strobeSel = clamp(Math.round(+value || 0), -1, 1); return; }
    if (path === 'lights.strobe') { st.strobeSel = value ? 1 : 0; return; }
    if (path === 'lights.beacon') { st.strobeSel = value ? -1 : 0; return; }
    super.set(path, value);
  }
  toggle(path) {
    const st = this.state;
    if (path.startsWith('cb.')) { const n = path.slice(3); st.cb[n] = !this.cb(n); return; }
    if (path === 'fuel.cock' || path === 'engine1.fuel') return this.set('fuel.cock', !st.fuel.cock);
    if (path === 'lights.strobe') return this.set(path, st.strobeSel !== 1);
    if (path === 'lights.beacon') return this.set(path, st.strobeSel !== -1);
    return super.toggle(path);
  }
  press(b) {
    // starter button: cranks whatever the key says (no spark with the magnetos off), until the engine runs or 3 s
    if (/^engine[12]?\.start$/.test(b)) { if (this.cb('startCtrl') && !this.main.running) { this._start(0); this._crank = 3; } return; }
    if (b === 'gmeter.reset') { this.state.gMax = this.state.gMin = 1; return; }
    return super.press(b);
  }

  _ctl() { super._ctl(); if (this.main && !this.cb('fuelPump')) this.main.ctl.pump = false; }

  update(dt, env = {}) {
    const st = this.state, fm = this.fm;
    if (this._crank > 0) { this._crank -= dt; if (this._crank <= 0 || this.main.running) { this._crank = 0; this.main.starter = false; } }
    if (dt > 0 && st.cb) {
      st.lights.strobe = st.strobeSel === 1 && this.cb('strobeWhite'); st.lights.beacon = st.strobeSel === -1 && this.cb('strobeRed');
      // a pulled breaker takes its consumer off the bus while the switch stays where it is
      const keep = [], cut = (o, k, n) => { if (o[k] && !this.cb(n)) { keep.push([o, k]); o[k] = false; } };
      cut(st.electrical, 'gen1', 'gen'); cut(st.electrical, 'gen1', 'genCtrl'); cut(st.electrical, 'avionics', 'avionicRelay'); cut(st, 'pitotHeat', 'pitotHeat');
      super.update(dt, env);
      if (!this.cb('flaps')) fm.flapMotor = false;
      for (const [o, k] of keep) o[k] = true;
      const g = this.cache?.ins?.gload ?? 1; if (!fm.crashed && Number.isFinite(g)) { st.gMax = Math.max(st.gMax, g); st.gMin = Math.min(st.gMin, g); }
    } else super.update(dt, env);
  }

  readouts(env = {}) { const r = super.readouts(env), st = this.state; r.gMax = st.gMax; r.gMin = st.gMin; r.fuelCock = !!st.fuel.cock; if (st.mute || !this.cb('stallWarning')) r.stallWarning = false; return r; }
}
