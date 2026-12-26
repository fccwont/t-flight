// Continental TSIO-520-VB (turbocharged, fuel-injected flat six, 325 hp at 2700 rpm / 39 inHg up to ~16,000 ft) with a
// McCauley 3-blade constant-speed, full-feathering propeller. Same interface as ../jet/turbofan.js Turbofan (JetSystems
// drives it), plus piston quantities: rpm, map (inHg), hp, egtF, chtF, ff (lb/h), oilPress, oilTempC, feather 0..1.
// The levers and switches of the engine come through this.ctl (set by PistonTwinSystems every frame):
//   { mixture 0..1, prop 0..1 (<= FEATHER_GATE = feather), magL, magR, pump }
import { clamp, lag, approach } from '../util.js';

export const PE = {
  hp: 325, rpmMax: 2700, rpmGovMin: 1500, mapMax: 39, critRatio: 2.42, // turbo pressure ratio: 39 inHg up to 16,000 ft
  ffMax: 205, // lb/h per engine at take-off power, full rich (34 gal/h)
  oilLow: 10, featherGate: 0.06, crank: 95, mapIdle: 11.5,
};
// naturally aspirated fuel-injected engines (Continental IO-550-C of the Baron 58: spec.pistonEngine = { na: true, hp,
// mapMax, ffMax }): manifold pressure follows the ambient pressure, a little extra power per inch from the lower
// exhaust back pressure at altitude; ctl.cowl 0..1 (cowl flaps) sets the cylinder cooling
const KW = 0.7457;
const PHI_FULL = 1.45; // fuel/air equivalence ratio at full rich
export const phiForMixture = (m) => (m < 0.03 ? 0 : 0.2 + (PHI_FULL - 0.2) * m);
// brake power vs mixture, relative to the full-rich book rating
const phiPower = (p) => {
  if (p < 0.55 || p > 1.9) return 0;
  const tab = [[0.55, 0.3], [0.7, 0.66], [0.85, 0.87], [1, 0.97], [1.15, 1.015], [1.3, 1.01], [1.45, 1], [1.9, 0.7]];
  for (let i = 1; i < tab.length; i++) if (p <= tab[i][0]) { const [a, b] = [tab[i - 1], tab[i]]; return a[1] + ((b[1] - a[1]) * (p - a[0])) / (b[0] - a[0]); }
  return 0.7;
};

export class PistonEngine {
  constructor(D = 1.94, opts = null) {
    this.pe = opts ? { ...PE, ...opts } : PE;
    this.D = D; this.A = (Math.PI * D * D) / 4;
    this.maxThrust = 5600; this.ffScale = 1;
    this.ctl = { mixture: 0, prop: 1, magL: false, magR: false, pump: false };
    this.reset('cold', 15);
  }

  reset(mode = 'cold', oatC = 15) {
    this.amb = 29.92;
    Object.assign(this, {
      rpm: 0, map: 29.9, hp: 0, bhpFrac: 0, chtF: oatC * 1.8 + 32, egtF: oatC * 1.8 + 32, oilPress: 0, oilTempC: oatC, ff: 0, thrust: 0, gross: 0,
      feather: 0, lit: false, starter: false, startT: 0, fireT: 0, rev: 0, ignOn: false, dieReason: '', startAborted: false, prime: 0, rough: false,
    });
    if (mode !== 'cold') Object.assign(this, { lit: true, rpm: 750, map: 12, oilPress: 45, oilTempC: 75, chtF: 290, egtF: 1050, ff: 14 });
  }

  // turbofan-style speeds for the shared systems: "core %" (alternator on line above ~50, hydraulic pump above 30)
  get n2() { return this.rpm < 5 ? 0 : 100 * Math.pow(this.rpm / 2700, 0.5); }
  get n1() { return clamp(this.bhpFrac * 100, 0, 110); } // % of rated power
  get itt() { return ((this.egtF - 32) * 5) / 9; }
  get running() { return this.lit && this.rpm > 420; }
  get starting() { return this.starter; }

  startPress(canStart) {
    if (this.starter) { this.starter = false; this.startAborted = true; return false; }
    if (this.running || !canStart) return false;
    this.starter = true; this.startT = 0; this.fireT = 0; this.startAborted = false;
    return true;
  }

  govRpm() {
    const p = this.ctl.prop;
    return this.pe.rpmGovMin + (this.pe.rpmMax - this.pe.rpmGovMin) * clamp((p - this.pe.featherGate) / (1 - this.pe.featherGate), 0, 1);
  }

  // manifold pressure for a throttle position; the wastegate holds it until the compressor runs out of ratio
  mapFor(lever, rpm, ambHg) {
    if (this.pe.na) return Math.min(ambHg, this.pe.mapIdle + (ambHg * 0.988 - this.pe.mapIdle) * clamp(lever, 0, 1));
    const want = 11.5 + (this.pe.mapMax - 11.5) * clamp(lever, 0, 1);
    const ratio = 1 + (this.pe.critRatio - 1) * clamp((rpm - 900) / 1500, 0, 1);
    return Math.min(want, ambHg * ratio);
  }
  leverForMap(map, ambHg = 29.92) { if (this.pe.na) return clamp((map - this.pe.mapIdle) / (ambHg * 0.988 - this.pe.mapIdle), 0, 1); return clamp((map - 11.5) / (this.pe.mapMax - 11.5), 0, 1); }

  // brake horsepower (friction included, negative when motored)
  bhp(rpm, map, burn) {
    const n = rpm / this.pe.rpmMax, fr = 4 + 30 * n * n;
    let k = clamp((map - 8) / (this.pe.mapMax - 8), 0, 1.1);
    if (this.pe.na) k += 0.41 * (1 - this.amb / 29.92) * clamp((map - 8) / Math.max(4, this.amb - 8), 0, 1);
    return burn * (this.pe.hp + 34) * n * k - fr * Math.min(1, rpm / 300);
  }

  // propeller power demand (W) in fixed (low-pitch stop / feathering) pitch
  propPower(rpm, V, rho) {
    const f = this.feather, n = rpm / 60, D = this.D;
    const J0 = 0.86 + 9 * f * f, cp = 0.046 + 0.5 * f;
    return cp * rho * n * n * n * D ** 5 - (cp / J0) * rho * n * n * V * D ** 4;
  }

  // equilibrium speed: governed, or the free balance of engine and propeller on the pitch stop
  balance(V, rho, lever, burn, ambHg) {
    let lo = 0, hi = 3600;
    for (let i = 0; i < 16; i++) {
      const m = (lo + hi) / 2;
      if (this.propPower(m, V, rho) < this.bhp(m, this.mapFor(lever, m, ambHg), burn) * KW * 1000) lo = m; else hi = m;
    }
    return this.feather > 0.05 ? lo : Math.min(lo, this.govRpm());
  }

  // thrust (N) of the propeller disc from the shaft power (momentum theory with a blade efficiency), minus the drag of
  // a windmilling / stopped / feathered propeller
  propThrust(P, V, rho, rpm) {
    let T = 0;
    if (P > 0) {
      const Pu = P * (0.735 + 0.15 * clamp(V / 75, 0, 1)) * (1 - this.feather);
      let w = Math.cbrt(Pu / (2 * rho * this.A));
      for (let i = 0; i < 8; i++) { const g = 2 * rho * this.A * (V + w) * (V + w) * w - Pu, d = 2 * rho * this.A * (V + w) * (V + 3 * w); w = Math.max(0.01, w - g / Math.max(d, 1)); }
      T = 2 * rho * this.A * (V + w) * w;
    }
    const q = 0.5 * rho * V * V, free = clamp(1 - P / 22000, 0, 1), f = this.feather;
    const cda = (rpm > 300 ? 0.30 : 0.36) * (1 - f) + 0.022 * f;
    return T - q * cda * free;
  }

  burnFactor(fuelOn) {
    const c = this.ctl, phi = phiForMixture(c.mixture), mags = c.magL && c.magR ? 1 : c.magL || c.magR ? 0.965 : 0;
    return fuelOn ? phiPower(phi) * mags : 0;
  }

  setSteady(lever, c) {
    const amb = (this.amb = 29.92 * (c.deltaT != null ? c.delta ?? c.deltaT : 1));
    this.lit = true; this.starter = false; this.feather = 0;
    const burn = this.burnFactor(true) || 1;
    this.rpm = this.balance(c.tas || 0, c.rho || 1.225, lever, burn, amb);
    this.map = this.mapFor(lever, this.rpm, amb);
    this.hp = this.bhp(this.rpm, this.map, burn); this.bhpFrac = Math.max(0, this.hp / this.pe.hp);
    this.ff = this._ffTarget();
    this.oilPress = 55; this.oilTempC = 82; this.chtF = 250 + 110 * this.bhpFrac; this.egtF = this._egtTarget();
    this.gross = this.thrust = this.propThrust(this.hp * KW * 1000, c.tas || 0, c.rho || 1.225, this.rpm);
  }

  _ffTarget() {
    const air = (this.rpm / this.pe.rpmMax) * clamp((this.map - 6.5) / (this.pe.mapMax - 6.5), 0, 1.1);
    return Math.max(16, this.pe.ffMax * air) * (phiForMixture(this.ctl.mixture) / PHI_FULL);
  }
  _egtTarget() {
    const phi = phiForMixture(this.ctl.mixture), one = this.ctl.magL !== this.ctl.magR ? 60 : 0;
    return 960 + 640 * Math.pow(clamp(this.bhpFrac, 0, 1), 0.45) * 0.9 + 40 - 560 * Math.pow(Math.abs(phi - 1.02), 1.25) + one;
  }

  update(dt, k) {
    const c = this.ctl, V = (k.mach || 0) * 20.0468 * Math.sqrt(k.oatC + 273.15), rho = (k.sigma ?? 1) * 1.225;
    const mach2 = 1 + 0.2 * (k.mach || 0) ** 2, amb = (this.amb = 29.92 * (k.deltaT ?? 1) / Math.pow(mach2, 3.5));
    const mags = c.magL || c.magR;
    // injector lines: primed by the boost pump (engine stopped) or still full after running
    if (this.lit) this.prime = 1;
    else if (c.pump && k.fuel && c.mixture > 0.3) this.prime = Math.min(1, this.prime + dt / 2.5);
    else this.prime = Math.max(0, this.prime - dt / 240);

    // --- starter ---
    if (this.starter) {
      this.startT += dt;
      if (k.starterPower <= 0.05 || (this.lit && this.rpm > 550) || this.startT > 15) { this.startAborted = !this.lit; this.starter = false; }
    }
    this.ignOn = !!mags && this.rpm > 20;

    // --- combustion ---
    const burn = this.burnFactor(k.fuel);
    if (k.disabled) { if (this.lit) this.dieReason = 'damage'; this.lit = false; }
    else if (this.lit) {
      if (burn <= 0) { this.lit = false; this.dieReason = !mags ? 'magnetos' : k.fuel ? 'mixture' : k.fuelLever ? 'starved' : 'cutoff'; }
      else if (this.rpm < 120 && !this.starter) { this.lit = false; this.dieReason = 'stalled'; }
    } else if (burn > 0 && this.prime > 0.6 && this.rpm > 55) {
      this.fireT += dt;
      if (this.fireT > 0.9) { this.lit = true; this.fireT = 0; this.dieReason = ''; }
    } else this.fireT = 0;
    this.rough = this.lit && phiForMixture(c.mixture) < 0.75;

    // --- feathering: oil pressure lost to the feather spring with the lever aft; below ~700 rpm on the ground the
    // start locks hold the blades. Coming out of feather needs the lever forward (accumulator / starter).
    const wantF = c.prop <= this.pe.featherGate && (this.feather > 0.02 || this.rpm > 600);
    this.feather = approach(this.feather, wantF ? 1 : 0, dt / (wantF ? 4 : 6));

    // --- speed ---
    const eff = this.lit ? burn : 0;
    let tgt = this.balance(V, rho, k.lever, eff, amb);
    if (!this.lit && V < 28) tgt = 0; // compression stops the propeller
    if (this.starter) tgt = Math.max(tgt, this.pe.crank * Math.min(1.1, k.starterPower));
    const up = tgt > this.rpm, quick = this.starter && !this.lit;
    this.rpm = lag(this.rpm, tgt, quick ? 0.35 : up ? (this.rpm < 600 ? 0.8 : 0.55) : this.lit ? 0.5 : 1.3, dt);
    if (!this.lit && !this.starter && this.rpm < 30 && tgt < 5) this.rpm = approach(this.rpm, 0, 30 * dt);

    this.map = lag(this.map, this.rpm < 60 ? amb : this.mapFor(k.lever, this.rpm, amb), 0.25, dt);
    this.hp = this.rpm < 60 ? 0 : this.bhp(this.rpm, this.map, eff);
    this.bhpFrac = this.lit ? clamp(this.hp / this.pe.hp, 0, 1.1) : 0;

    // --- gauges ---
    this.ff = lag(this.ff, this.lit ? this._ffTarget() : c.pump && this.prime < 1 && k.fuel && c.mixture > 0.3 ? 20 : 0, 0.4, dt);
    const oatF = k.oatC * 1.8 + 32;
    this.egtF = lag(this.egtF, this.lit ? this._egtTarget() : oatF, this.lit ? 3 : 25, dt);
    const cool = (1 - 0.18 * clamp((k.ias || 0) / 160, 0, 1)) * (c.cowl != null ? 1.12 - 0.24 * c.cowl : 1);
    this.chtF = lag(this.chtF, this.lit ? oatF * 0.4 + 215 + 215 * this.bhpFrac * cool : oatF, this.lit ? 75 : 500, dt);
    const visc = clamp(1.25 - (this.oilTempC - 20) / 260, 0.85, 1.4);
    this.oilPress = lag(this.oilPress, this.rpm < 30 ? 0 : Math.min(78, (12 + 50 * Math.min(1, this.rpm / 1700)) * visc), 0.9, dt);
    this.oilTempC = lag(this.oilTempC, this.lit ? 72 + 0.15 * k.oatC + 18 * this.bhpFrac : k.oatC, this.lit ? 160 : 900, dt);

    // --- thrust ---
    this.gross = this.propThrust(Math.max(0, this.hp) * KW * 1000, V, rho, this.rpm);
    this.thrust = lag(this.thrust, this.gross, 0.12, dt);
    return this;
  }
}
