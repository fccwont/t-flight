// Single-engine jet systems (Cirrus Vision SF50, 1x Williams FJ33-5A): JetSystems with one real turbofan. JetSystems assumes
// a left and a right engine; here engine 2 is a read-only view of engine 1 (same N1 / N2 / ITT / thrust, no fuel flow, no
// starter, no update of its own), so gauges, sound, HUD and the averages in JetSystems stay right without touching it.
// Differences from the twin: one thrust entry, both generators on the one engine (GEN 1 = starter-generator, GEN 2 = second
// alternator), automatic left / right tank selection, an electric hydraulic pump for the gear that runs on demand, no
// reverser, no speedbrake, and the CAPS parachute state.
import { JetSystems } from './JetSystems.js';
import { Turbofan } from './turbofan.js';

export class SingleJetSystems extends JetSystems {
  constructor(fm, world) {
    super(fm, world);
    const e = (fm.spec.engines || [])[0] || { maxThrust: 8210 };
    const main = new Turbofan(e.maxThrust, e.ffScale);
    this.main = main;
    this.eng = this.engines = [main, Object.assign(Object.create(main), {
      starter: false, ignOn: false, ff: 0, reset() {}, update() { return this; }, setSteady() {}, startPress: () => false,
    })];
    this._specIdx = [0, 0];
    this._nSpec = 1;
    this._side = null;
    this._thr = [0];
    fm.jetThrust = this._thr;
    this.single = true;
    this.reset('cold');
  }

  reset(mode) {
    super.reset(mode);
    this.state.fuel.crossfeed = true; // automatic tank selection: feeds from the fuller wing
    this.state.caps = false;
    this.capsT = 0;
  }

  set(path, value) {
    if (path === 'engine.reverse') return; // no reverser
    if (path === 'fuel.crossfeed') value = true;
    if (path.startsWith('engine2.')) path = path.replace('engine2', 'engine1');
    super.set(path, value);
    if (path === 'engine1.fuel') this.state.engine2.fuel = this.state.engine1.fuel;
    if (path === 'engine1.ign') this.state.engine2.ign = this.state.engine1.ign;
  }

  press(button) {
    return super.press(button.startsWith('engine2.') ? button.replace('engine2', 'engine1') : button);
  }

  update(dt, env = {}) {
    const st = this.state, fm = this.fm;
    fm.controls.speedbrake = 0;
    st.engine.reverse = 0;
    // gear pump on demand (SF50: electric power pack), flaps are electric too
    const gearT = fm.controls.gear >= 0.5 ? 1 : 0;
    const moving = this._gearPosArr().some((p) => Math.abs(p - gearT) > 0.01) || Math.abs((fm.flap || 0) - (fm.controls.flaps || 0)) > 1e-3;
    st.hydraulics.auxPump = moving || this.hyd < 1200;
    super.update(dt, env);
    this.wind = env.wind || null;
    if (st.caps) this._caps(dt, env);
  }

  // Cirrus Airframe Parachute System: canopy (~16 m) opens over ~5 s (reefed first), brings the aircraft to a level attitude
  // and a descent of about 1700 ft/min; it collapses on the ground.
  _caps(dt, env) {
    const fm = this.fm, down = fm.onGround && Math.hypot(...fm.vel) < 12;
    if (this.capsT < 5 || !down) this.capsT += dt;
    this.capsDown = down ? Math.min(1, (this.capsDown || 0) + dt / 4) : 0;
    const t = this.capsT, open = this.capsOpen = Math.max(0, Math.min(1, t < 0.7 ? 0 : t < 2.5 ? 0.12 * ((t - 0.7) / 1.8) : 0.12 + 0.88 * ((t - 2.5) / 2.5))) * (1 - this.capsDown);
    if (!open) return;
    const w = env.wind || [0, 0, 0], v = [0, 1, 2].map((i) => fm.vel[i] - (w[i] || 0)), V = Math.hypot(...v), rho = 1.225 * Math.pow(Math.max(0.1, 1 - 2.2558e-5 * Math.max(0, fm.pos[1])), 4.256);
    const k = Math.min(3 * 9.81 * dt / Math.max(V, 0.5), (rho * V * 560 * open * open * dt) / (2 * (fm.mass || 2480)));
    for (let i = 0; i < 3; i++) fm.vel[i] -= (v[i] * k) / (1 + k);
    const [x, y, z, q] = fm.q, up = [2 * (x * y + q * z), 1 - 2 * (x * x + z * z), 2 * (y * z - q * x)]; // world up in the body frame
    const g = 2.6 * open * dt, d = Math.exp(-1.8 * open * dt);
    fm.w[0] = fm.w[0] * d + up[2] * g; fm.w[1] *= d; fm.w[2] = fm.w[2] * d - up[0] * g;
  }

  readouts(env = {}) {
    const r = super.readouts(env), e = this.main;
    r.fuelFlowPph = [e.ff];
    r.thrust = [e.thrust];
    r.thrustLbs = [e.thrust / 4.44822];
    r.engines = [r.engines[0]];
    r.singleEngine = true;
    r.thrustPct = Math.max(0, Math.min(100, (100 * e.gross) / (e.maxThrust * Math.max(0.05, this._c?.lapse ?? 1))));
    r.caps = !!this.state.caps;
    for (const k of ['ign2', 'start2', 'oilPress2']) r.annunciators[k] = false;
    return r;
  }
}
