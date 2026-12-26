// Baron 58 systems: PistonTwinSystems (IO-550-C engines from spec.pistonEngine, electric gear) plus what the Baron's
// own panel has: cowl flaps per engine (cooling against a little drag), two landing lights, propeller / windshield /
// surface de-ice, rudder and aileron trim.
// Extra state: engine1|2.cowl 0..1 (1 = open), lights.landingL / landingR (lights.landing = either), ice.{prop, window,
// surface}; fm.controls.rudderTrim / aileronTrim -1..1.
import { clamp } from '../util.js';
import { PistonTwinSystems } from './PistonTwinSystems.js';

export class B58Systems extends PistonTwinSystems {
  _applyPending(atReset = false) {
    const st = this.state, mode = this._pending?.mode;
    if (atReset || st.engine1.cowl === undefined) {
      for (const k of ['engine1', 'engine2']) st[k].cowl = mode === 'air' ? 0 : 1;
      st.ice = { prop: false, window: false, surface: false };
      this.fm.controls.rudderTrim = this.fm.controls.aileronTrim = 0;
      this.cowlPos = [st.engine1.cowl, st.engine2.cowl];
    }
    super._applyPending(atReset);
    st.lights.landingL = st.lights.landingR = !!st.lights.landing;
  }

  set(path, value) {
    const L = this.state.lights;
    if (path === 'lights.landing') L.landingL = L.landingR = !!value;
    if (path === 'lights.landingL' || path === 'lights.landingR') { L[path.slice(7)] = !!value; L.landing = L.landingL || L.landingR; return; }
    const m = /^engine([12])\.cowl$/.exec(path);
    if (m) { this.state['engine' + m[1]].cowl = clamp(+value || 0, 0, 1); return; }
    super.set(path, value);
  }

  _loads() {
    const i = this.state.ice || {};
    return super._loads() + (i.prop ? 20 : 0) + (i.window ? 9 : 0) + (this.gearMotor ? 25 : 0);
  }

  update(dt, env = {}) {
    if (!(dt > 0)) return;
    const st = this.state, fm = this.fm;
    super.update(dt, env);
    const gp = fm.gearPos ?? 1;
    this.gearMotor = this.powered && Math.abs(gp - (fm.controls.gear >= 0.5 ? 1 : 0)) > 0.01;
    for (let i = 0; i < 2; i++) this.cowlPos[i] += clamp(st['engine' + (i + 1)].cowl - this.cowlPos[i], -dt * 2, dt * 2);
    fm.extraCdA = ((this.cowlPos[0] + this.cowlPos[1]) / 2) * (fm.spec.cowlCdA || 0);
  }

  readouts(env = {}) {
    const r = super.readouts(env), st = this.state;
    r.propAmps = this.powered && st.ice?.prop ? 14 + 5 * Math.min(1, ((this.eng[0].rpm > 300) + (this.eng[1].rpm > 300)) / 2) : 0;
    r.cowl = this.cowlPos;
    return r;
  }
}
