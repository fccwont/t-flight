// Naturally aspirated single piston engine + propeller for the light singles on the jet code path (Cirrus SR22: IO-550-N with a
// constant-speed 3-blade propeller worked by the power lever; Piper PA-18: O-320 with a carburettor and a fixed-pitch propeller).
// Interface of ../jet/turbofan.js Turbofan (JetSystems drives it) plus piston quantities. All constants come from
// spec.engines[0].piston; controls through this.ctl = { mixture 0..1, mags 0..3 (off, R, L, both), pump, carbHeat, prime }.
import { clamp, lag, approach } from '../util.js';

const KW = 745.7;
const phiFor = (m, full) => (m < 0.03 ? 0 : 0.2 + (full - 0.2) * m);
const TAB = [[0.55, 0.3], [0.7, 0.66], [0.85, 0.87], [1, 0.97], [1.15, 1.015], [1.3, 1.01], [1.45, 1], [1.9, 0.72], [2.6, 0]];
const phiPower = (p) => {
  if (p < 0.55 || p > 2.6) return 0;
  for (let i = 1; i < TAB.length; i++) if (p <= TAB[i][0]) { const a = TAB[i - 1], b = TAB[i]; return a[1] + ((b[1] - a[1]) * (p - a[0])) / (b[0] - a[0]); }
  return 0;
};

export class SingleEngine {
  constructor(c) {
    this.c = { hp: 180, rpmMax: 2700, D: 1.9, idleMap: 11, ffMax: 100, phiFull: 1.4, cp0: 0.05, J0: 0.95, jExp: 3.5, eta0: 0.6, eta1: 0.86, etaV: 80, etaExp: 0.5, windCda: 0.2, oilMax: 60, crank: 110, ...c };
    this.A = (Math.PI * this.c.D ** 2) / 4;
    this.maxThrust = 4000; this.ffScale = 1;
    this.ctl = { mixture: 0, mags: 0, pump: false, carbHeat: false, prime: 0 };
    this.reset('cold', 15);
  }

  reset(mode = 'cold', oatC = 15) {
    Object.assign(this, { rpm: 0, map: 29.9, hp: 0, bhpFrac: 0, chtF: oatC * 1.8 + 32, egtF: oatC * 1.8 + 32, oilPress: 0, oilTempC: oatC, ff: 0, thrust: 0, gross: 0, lit: false, starter: false, startT: 0, fireT: 0, rev: 0, ignOn: false, dieReason: '', startAborted: false, prime: 0, rough: false, iced: 0 });
    if (mode !== 'cold') Object.assign(this, { lit: true, rpm: 750, map: 12, oilPress: 40, oilTempC: 75, chtF: 280, egtF: 1050, ff: 12, prime: 1 });
  }

  get n2() { return this.rpm < 5 ? 0 : 100 * Math.sqrt(this.rpm / 2700); } // "core %" of the shared systems: alternator above 50 = 675 rpm
  get n1() { return clamp(this.bhpFrac * 100, 0, 110); }
  get itt() { return ((this.egtF - 32) * 5) / 9; }
  get running() { return this.lit && this.rpm > 380; }
  get starting() { return this.starter; }

  startPress(canStart) { // the key turned to START; released again by PistonSingleSystems
    if (this.starter || !canStart) return false;
    this.starter = true; this.startT = 0; return true;
  }

  // governed speed for a power lever position (constant speed only): the Cirrus lever holds 2500 rpm and gives 2700 at the stop
  govRpm(lever) { const g = this.c.gov; if (!g) return 9999; const x = clamp(lever, 0, 1); return x > 0.93 ? g[1] + (g[2] - g[1]) * clamp((x - 0.93) / 0.05, 0, 1) : g[0] + (g[1] - g[0]) * clamp(x / 0.45, 0, 1); }

  mapFor(lever, rpm, amb) {
    const top = amb - (0.25 + 0.55 * (rpm / this.c.rpmMax) ** 2), low = Math.min(top, this.c.idleMap * clamp(1.3 - 0.35 * (rpm / 900), 0.72, 1.3)), x = clamp(lever, 0, 1);
    return low + (top - low) * Math.sin((Math.pow(x, 0.92) * Math.PI) / 2);
  }

  // indicated power from the charge, minus pumping (throttle closed against the exhaust pressure) and friction
  bhp(rpm, map, amb, burn, theta = 1) {
    const c = this.c, n = rpm / c.rpmMax, fr = c.hp * (0.013 + 0.085 * n * n) * Math.min(1, rpm / 300);
    return n * (burn * c.hp * 1.1 * (map / 29.1) / Math.sqrt(theta) - c.hp * (burn > 0 ? 0.235 : 0.09) * Math.max(0, amb - map - 0.8) / 18) - fr;
  }

  propPower(rpm, V, rho) {
    const c = this.c, n = Math.max(rpm, 1) / 60, J = V / (n * c.D);
    return rho * n ** 3 * c.D ** 5 * c.cp0 * Math.max(-4, 1 - Math.pow(J / c.J0, c.jExp));
  }

  balance(V, rho, lever, burn, amb, theta) {
    let lo = 0, hi = 3600;
    for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (this.propPower(m, V, rho) < this.bhp(m, this.mapFor(lever, m, amb), amb, burn, theta) * KW) lo = m; else hi = m; }
    return Math.min(lo, this.govRpm(lever));
  }

  propThrust(P, V, rho) {
    const c = this.c, A = this.A; let T = 0;
    if (P > 0) {
      const Pu = P * (c.eta0 + (c.eta1 - c.eta0) * Math.pow(clamp(V / c.etaV, 0, 1), c.etaExp));
      let w = Math.cbrt(Pu / (2 * rho * A));
      for (let i = 0; i < 8; i++) { const g = 2 * rho * A * (V + w) * (V + w) * w - Pu, d = 2 * rho * A * (V + w) * (V + 3 * w); w = Math.max(0.01, w - g / Math.max(d, 1)); }
      T = 2 * rho * A * (V + w) * w;
    }
    return T - 0.5 * rho * V * V * c.windCda * clamp(1 - P / (c.hp * 75), 0, 1); // idling / stopped blades brake
  }

  burnFactor(fuelOn, sigma = 1) {
    const c = this.ctl, m = c.mags === 3 ? 1 : c.mags > 0 ? 0.965 : 0;
    this.phi = phiFor(c.mixture, this.c.phiFull) / Math.pow(clamp(sigma, 0.3, 1.1), 0.55) * (c.carbHeat ? 1.06 : 1); // unleaned mixture gets richer with altitude
    return fuelOn ? phiPower(this.phi) * m * (c.carbHeat ? 0.94 : 1) * (1 - 0.5 * this.iced) : 0;
  }

  setSteady(lever, c) {
    const amb = 29.92 * (c.delta ?? 1), th = (c.oatC + 273.15) / 288.15;
    this.lit = true; this.starter = false; this.prime = 1;
    const burn = this.burnFactor(true, c.sigma) || 1, V = c.tas || 0, rho = c.rho || 1.225;
    this.rpm = this.balance(V, rho, lever, burn, amb, th); this.map = this.mapFor(lever, this.rpm, amb);
    this.hp = this.bhp(this.rpm, this.map, amb, burn, th); this.bhpFrac = Math.max(0, this.hp / this.c.hp);
    this.ff = this._ff(); this.oilPress = this._oil(); this.oilTempC = 82; this.chtF = 250 + 110 * this.bhpFrac; this.egtF = this._egt();
    this.gross = this.thrust = this.propThrust(Math.max(0, this.hp) * KW, V, rho);
  }

  _ff() { const c = this.c, air = (this.rpm / c.rpmMax) * clamp(this.map / 29.1, 0, 1.05); return Math.max(c.ffMax * 0.045, c.ffMax * (1.12 * air - 0.12)) * clamp(phiFor(this.ctl.mixture, c.phiFull) / c.phiFull, 0, 1); }
  _egt() { return 1000 + 580 * Math.pow(clamp(this.bhpFrac, 0, 1), 0.45) - 520 * Math.pow(Math.abs((this.phi || 1) - 1.02), 1.25) + (this.ctl.mags && this.ctl.mags < 3 ? 60 : 0); }
  _oil() { return this.rpm < 30 ? 0 : this.c.oilMax * (0.3 + 0.7 * Math.min(1, this.rpm / 1700)) * clamp(1.25 - (this.oilTempC - 20) / 260, 0.85, 1.35); }

  update(dt, k) {
    const c = this.ctl, V = (k.mach || 0) * 20.0468 * Math.sqrt(k.oatC + 273.15), rho = (k.sigma ?? 1) * 1.225, th = (k.oatC + 273.15) / 288.15;
    const amb = 29.92 * (k.deltaT ?? 1);
    // induction: injector lines filled by the electric pump (injected engine) / a few primer strokes or throttle pumps (carburettor)
    if (this.lit) this.prime = 1;
    else if (!this.c.carb && c.pump && k.fuel && c.mixture > 0.3) this.prime = Math.min(1, this.prime + dt / 2.5);
    else this.prime = Math.max(0, this.prime - dt / 240);
    if (this.starter) { this.startT += dt; if (k.starterPower <= 0.05) this.starter = false; }
    this.ignOn = c.mags > 0 && this.rpm > 20;
    const burn = this.burnFactor(k.fuel, k.sigma);
    if (k.disabled) { if (this.lit) this.dieReason = 'damage'; this.lit = false; }
    else if (this.lit) {
      if (burn <= 0) { this.lit = false; this.dieReason = !c.mags ? 'magnetos' : k.fuel ? 'mixture' : k.fuelLever ? 'starved' : 'cutoff'; }
      else if (this.rpm < 120 && !this.starter) { this.lit = false; this.dieReason = 'stalled'; }
    } else if (burn > 0 && this.prime > (this.c.carb && this.chtF > 120 ? 0.05 : 0.5) && this.rpm > 55) {
      this.fireT += dt; if (this.fireT > 0.9) { this.lit = true; this.fireT = 0; this.dieReason = ''; }
    } else this.fireT = 0;
    this.rough = this.lit && ((this.phi || 1) < 0.75 || this.phi > 1.75 || this.iced > 0.3);
    // speed
    const eff = this.lit ? burn : 0; let tgt = this.balance(V, rho, k.lever, eff, amb, th);
    if (!this.lit && V < 30) tgt = 0;
    if (this.starter) tgt = Math.max(tgt, this.c.crank * Math.min(1.1, k.starterPower));
    this.rpm = lag(this.rpm, tgt, this.starter && !this.lit ? 0.35 : tgt > this.rpm ? (this.rpm < 600 ? 0.8 : 0.5) : this.lit ? 0.5 : 1.3, dt);
    if (!this.lit && !this.starter && this.rpm < 30 && tgt < 5) this.rpm = approach(this.rpm, 0, 30 * dt);
    this.map = lag(this.map, this.rpm < 60 ? amb : this.mapFor(k.lever, this.rpm, amb), 0.2, dt);
    this.hp = this.rpm < 60 ? 0 : this.bhp(this.rpm, this.map, amb, eff, th);
    this.bhpFrac = this.lit ? clamp(this.hp / this.c.hp, 0, 1.1) : 0;
    this.ff = lag(this.ff, this.lit ? this._ff() : !this.c.carb && c.pump && this.prime < 1 && k.fuel && c.mixture > 0.3 ? 18 : 0, 0.4, dt);
    const oatF = k.oatC * 1.8 + 32, cool = 1 - 0.18 * clamp((k.ias || 0) / 140, 0, 1);
    this.egtF = lag(this.egtF, this.lit ? this._egt() : oatF, this.lit ? 3 : 25, dt);
    this.chtF = lag(this.chtF, this.lit ? oatF * 0.4 + 210 + 200 * this.bhpFrac * cool : oatF, this.lit ? 70 : 500, dt);
    this.oilPress = lag(this.oilPress, this._oil(), 0.9, dt);
    this.oilTempC = lag(this.oilTempC, this.lit ? 70 + 0.15 * k.oatC + 18 * this.bhpFrac : k.oatC, this.lit ? 150 : 900, dt);
    this.gross = this.propThrust(Math.max(0, this.hp) * KW, V, rho);
    this.thrust = lag(this.thrust, this.gross, 0.12, dt);
    return this;
  }
}
