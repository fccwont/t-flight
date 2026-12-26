// Pratt & Whitney Canada PT6A-60A with its Hartzell four-blade propeller (King Air 350): the free-turbine engine of
// jet/TurbopropSystems.js with what a King Air engine has on top of it: a propeller lever (1450-1700 rpm, feather at the
// bottom), a condition lever (cut-off, low idle, high idle), ground fine pitch, autofeather, windmilling after a failure,
// and the ice vanes (inertial separators).
import { TurbopropEngine } from '../jet/TurbopropSystems.js';
import { clamp, lag } from '../util.js';

export const PT6A60A = {
  hp: 1050, npGov: 1700, npMin: 1450, area: Math.PI * 1.3335 ** 2,
  thermo: 1745, ngIdleLo: 62, ngIdleHi: 70, ngIdle: 62, ngMax: 104, ngZero: 54, starterNg: 21, lightNg: 12, starterOut: 52, starterLimit: 40,
  totIdle: 590, totMax: 790, totStart: 760, kp: 2.4e-5,
};
export const FEATHER_GATE = 0.12, CUTOFF_GATE = 0.12; // lever travel below the gate

export class PT6Engine extends TurbopropEngine {
  constructor(o = {}) {
    super({ ...PT6A60A, ...o });
    this.maxThrust = 14000;
    this.ctl = { prop: 1, cond: 0, vane: false, autofeather: false, onGround: true, lever: 0 };
  }

  reset(mode, oatC) {
    super.reset(mode, oatC);
    this.trqFt = 0; this.afFired = false;
  }

  get rpm() { return this.np; }
  propRpmFor(lever) { return lever <= FEATHER_GATE ? this.c.npMin : this.c.npMin + (this.c.npGov0 - this.c.npMin) * ((lever - FEATHER_GATE) / (1 - FEATHER_GATE)); }

  _controls() {
    const c = this.c, q = this.ctl;
    c.npGov0 ??= c.npGov;
    c.npGov = this.propRpmFor(q.prop);
    c.ngIdle = c.ngIdleLo + (c.ngIdleHi - c.ngIdleLo) * clamp((q.cond - 0.4) / 0.5, 0, 1);
  }

  // (power falls faster with height than in the small engine of the base class: ~870 shp at FL240, ~550 at FL350)
  _thermo(k) { return super._thermo(k) * Math.pow(k.sigma ?? 1, 0.3) * (this.ctl.vane ? 0.93 : 1); }
  _tot(k) { const isa = 15 - 0.0019812 * (k.altFt || 0); return super._tot({ oatC: 15 + ((k.oatC ?? 15) - isa) }); }
  _ff() { return 88 + 0.45 * this.hp; } // lb/h
  _featherTarget(k) {
    if (this.ctl.prop <= FEATHER_GATE || this.afFired) return 1;
    return this.lit ? 0 : this.np > 180 ? 0 : 1; // stopped: the oil drains and the springs feather the blades
  }
  _windmill(V) { return Math.min(this.c.npGov, 21 * Math.max(0, V - 12)) * (1 - this.feather); }

  propThrust(P, V, rho) {
    const A = this.c.area, f = this.feather; let T = 0;
    if (P > 0) {
      let eff = (0.60 + 0.285 * Math.sqrt(clamp(V / 65, 0, 1))) * (1 - 0.97 * f);
      if (this.ctl.onGround) eff *= 0.2 + 0.8 * clamp(this.ctl.lever / 0.12, 0, 1); // ground fine: flat blades at the idle stop
      const Pu = P * eff; let w = Math.cbrt(Pu / (2 * rho * A));
      for (let i = 0; i < 8; i++) { const g = 2 * rho * A * (V + w) * (V + w) * w - Pu, d = 2 * rho * A * (V + w) * (V + 3 * w); w = Math.max(0.01, w - g / Math.max(d, 1)); }
      T = 2 * rho * A * (V + w) * w;
    }
    return T - 0.5 * rho * V * V * ((this.lit ? 0.42 : 0.62) * (1 - f) + 0.035 * f) * clamp(1 - P / 110000, 0, 1);
  }

  setSteady(lever, c) { this._controls(); this.ctl.lever = lever; super.setSteady(lever, c); this.trqFt = this._ft(); }
  _ft() { return this.np > 60 ? (this.hp * 5252) / this.np : 0; }

  update(dt, k) {
    this._controls();
    Object.assign(this.ctl, { lever: k.lever, onGround: k.onGround });
    super.update(dt, k);
    this.trqFt = lag(this.trqFt, this.lit ? Math.min(5200, this._ft()) : 0, 0.3, dt);
    return this;
  }
}
