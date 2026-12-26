// Garrett (Honeywell) TFE731-2 two-spool geared turbofan, as fitted to the Learjet 35A (3500 lbf each).
// Pure JS. The HP spool (N2) carries the dynamics: starter-generator motoring, igniters, fuel scheduling,
// light-off, acceleration to idle and the governed range (fuel control with acceleration / deceleration
// schedules). The fan (N1) follows N2 with a little lag. Gross thrust = f(N1) x density / Mach lapse,
// ITT, fuel flow (pph, corrected-flow style scaling), oil pressure / temperature and the thrust reverser.
import { clamp, lag, approach } from '../util.js';

export const TFE731 = {
  n1Idle: 33, n2Idle: 56, // ground idle (%)
  n1TO: 98.5, n2TO: 97, // take-off rating at sea level, static
  n1Limit: 101.5,
  n2Motor: 24, // what the starter-generator alone can motor the core to
  n2LightOff: 10, // the fuel computer introduces start fuel above this N2
  n2Cutout: 50, // starter speed switch
  lightOffDelay: 2.0, // s from fuel + spark to light-off
  starterLimit: 60, // s, starter duty limit (start aborted if no light-off by then)
  ffTO: 1300, ffIdle: 250, // pph per engine at sea level static (take-off / ground idle)
  revN1: 90, revEff: 0.52, // max N1 in reverse, reverse thrust per unit forward gross thrust
  oilLow: 25, // psi
};
const T = TFE731;

// Steady-state fan speed for a core speed (both %), and the inverse.
export function n1FromN2(n2) {
  if (n2 <= T.n2Idle) return T.n1Idle * Math.pow(Math.max(0, n2) / T.n2Idle, 1.6);
  return T.n1Idle + (T.n1TO - T.n1Idle) * Math.pow((n2 - T.n2Idle) / (T.n2TO - T.n2Idle), 1.15);
}
export function n2FromN1(n1) {
  if (n1 <= T.n1Idle) return T.n2Idle * Math.pow(Math.max(0, n1) / T.n1Idle, 1 / 1.6);
  return T.n2Idle + (T.n2TO - T.n2Idle) * Math.pow((n1 - T.n1Idle) / (T.n1TO - T.n1Idle), 1 / 1.15);
}

// Gross thrust as a fraction of what full throttle gives at this altitude (= lapse x rating) at fan speed n1 (%).
// The curve steepens with altitude (the fan runs near its corrected-speed limit in the cold high air), so cruise
// thrust needs ~90-95 % N1 at FL410 like the real engine.
const thrustExp = (altFt) => 2.6 + 2.4 * clamp((altFt || 0) / 41000, 0, 1.1);
export const n1ThrustFrac = (n1, altFt = 0) => Math.pow(Math.max(0, n1) / maxN1(altFt), thrustExp(altFt));
export const n1ForThrustFrac = (f, altFt = 0) => maxN1(altFt) * Math.pow(clamp(f, 0, 1.2), 1 / thrustExp(altFt));
// Installed thrust lapse with density ratio sigma and Mach number.
export const thrustLapse = (sigma, mach) => Math.pow(Math.max(0, sigma), 0.85) * clamp(1 - 0.7 * mach + 0.35 * mach * mach, 0.3, 1.2);

// Fuel flow (pph) at fan speed n1 (%), total pressure / temperature ratios at the inlet.
export function fuelFlowPph(n1, deltaT, thetaT) {
  let sl;
  if (n1 >= T.n1Idle) sl = T.ffIdle + (T.ffTO - T.ffIdle) * Math.pow(clamp((n1 - T.n1Idle) / (T.n1TO - T.n1Idle), 0, 1.25), 1.7);
  else sl = T.ffIdle * Math.pow(Math.max(0, n1) / T.n1Idle, 0.8);
  return sl * Math.pow(Math.max(1e-3, deltaT * Math.sqrt(thetaT)), 0.63);
}

// Steady inter-turbine temperature (deg C) at fan speed n1, outside air temperature and altitude.
export function ittSteady(n1, oatC, altFt) {
  const x = Math.max(0, (n1 - T.n1Idle) / (T.n1TO - T.n1Idle));
  return 470 + 370 * Math.pow(x, 1.5) + 0.9 * (oatC - 15) + 60 * clamp(altFt / 41000, 0, 1.15);
}

// Flight idle rises with altitude (minimum fuel schedule); ground idle on the ground.
export const idleN1 = (onGround, altFt) => T.n1Idle + (onGround ? 0 : 12 * clamp(altFt / 41000, 0, 1.1));
export const maxN1 = (altFt) => Math.min(T.n1Limit, T.n1TO + 2 * clamp(altFt / 41000, 0, 1));
// Fan speed the fuel control schedules for a thrust lever position (0 = idle .. 1 = take-off).
export const n1ForLever = (lever, onGround, altFt) => {
  const lo = idleN1(onGround, altFt);
  return lo + (maxN1(altFt) - lo) * clamp(lever, 0, 1);
};
export const leverForN1 = (n1, onGround, altFt) => {
  const lo = idleN1(onGround, altFt);
  return clamp((n1 - lo) / (maxN1(altFt) - lo), 0, 1);
};

export class Turbofan {
  // ffScale: fuel flow relative to the TFE731 (bigger engines burn proportionally more; 1 for the Learjet)
  constructor(maxThrust = 15570, ffScale = maxThrust / 15570) {
    this.maxThrust = maxThrust;
    this.ffScale = ffScale;
    this.reset('cold', 15);
  }

  reset(mode = 'cold', oatC = 15) {
    this.n1 = 0;
    this.n2 = 0;
    this.itt = oatC;
    this.oilPress = 0;
    this.oilTempC = oatC;
    this.ff = 0;
    this.thrust = 0;
    this.gross = 0;
    this.lit = false;
    this.starter = false;
    this.startT = 0;
    this.lightT = 0;
    this.rev = 0; // reverser position 0 stowed .. 1 deployed
    this.ignOn = false;
    this.dieReason = '';
    this.startAborted = false;
    if (mode !== 'cold') {
      this.lit = true;
      this.n2 = T.n2Idle;
      this.n1 = T.n1Idle;
      this.itt = ittSteady(T.n1Idle, oatC, 0);
      this.oilPress = this._oilTarget();
      this.oilTempC = 70;
      this.ff = T.ffIdle * this.ffScale;
    }
  }

  // Running = burning fuel and above self-sustaining speed (what the HUD / sound call "engine running").
  get running() {
    return this.lit && this.n2 >= 40;
  }
  get starting() {
    return this.starter || (this.lit && this.n2 < T.n2Idle - 2);
  }

  // Momentary START button. Second press while the starter is engaged aborts (disengages the starter).
  // canStart: starter power available. Returns true if the starter engaged.
  startPress(canStart) {
    if (this.starter) {
      this.starter = false;
      this.startAborted = true;
      return false;
    }
    if (this.lit && this.n2 >= 45) return false;
    if (!canStart) return false;
    this.starter = true;
    this.startT = 0;
    this.startAborted = false;
    return true;
  }

  _oilTarget() {
    return this.n2 < 3 ? 0 : 2 + 44 * Math.pow(this.n2 / T.n2TO, 0.7);
  }

  // Put the engine straight into a stabilised condition (resets: 'ready' / 'air').
  setSteady(lever, c) {
    const n1 = n1ForLever(lever, c.onGround, c.altFt);
    this.lit = true;
    this.starter = false;
    this.n1 = n1;
    this.n2 = n2FromN1(n1);
    this.itt = ittSteady(n1, c.oatC, c.altFt);
    this.oilPress = this._oilTarget();
    this.oilTempC = 60 + 30 * (n1 / 100);
    this.ff = fuelFlowPph(n1, c.deltaT, c.thetaT) * this.ffScale;
    this.gross = this.maxThrust * n1ThrustFrac(n1, c.altFt) * (c.lapse ?? thrustLapse(c.sigma, c.mach));
    this.thrust = this.gross;
    this.rev = 0;
  }

  // k: { lever 0..1 (forward), revCmd 0..1 (reverse power once deployed), revDeploy bool, fuel (lever ON and fuel at the pump), fuelLever,
  //      ign (continuous ignition powered), ignPower (exciters have DC power), starterPower 0..1.15,
  //      ias kt, mach, sigma, lapse (optional thrust lapse, else thrustLapse(sigma, mach)), deltaT, thetaT, altFt, oatC,
  //      qbar Pa, onGround, disabled }
  update(dt, k) {
    // --- starter-generator ---
    if (this.starter) {
      this.startT += dt;
      if (k.starterPower <= 0.05) this.starter = false; // bus collapsed: start relay drops out
      else if (this.lit && this.n2 >= T.n2Cutout) this.starter = false; // speed switch
      else if (this.startT > T.starterLimit && !this.lit) { this.starter = false; this.startAborted = true; }
      else if (this.startT > T.starterLimit * 1.5) this.starter = false;
    }
    const ign = (this.starter && k.ignPower) || !!k.ign;
    this.ignOn = ign;

    // --- combustion ---
    if (k.disabled) {
      if (this.lit) this.dieReason = 'damage';
      this.lit = false;
      this.lightT = 0;
    } else if (this.lit) {
      if (!k.fuel) {
        this.lit = false;
        this.dieReason = k.fuelLever ? 'starved' : 'cutoff';
      } else if (this.n2 < 8) {
        this.lit = false;
        this.dieReason = 'hung';
      }
    } else if (k.fuel && ign && this.n2 >= T.n2LightOff) {
      this.lightT += dt;
      if (this.lightT >= T.lightOffDelay) {
        this.lit = true;
        this.lightT = 0;
        this.dieReason = '';
      }
    } else this.lightT = 0;

    // --- core (N2) ---
    const sp = this.starter ? clamp(k.starterPower, 0, 1.15) : 0;
    const wind = clamp(0.06 * (k.ias || 0), 0, 28); // windmilling core speed
    const lo = idleN1(k.onGround, k.altFt);
    let n1Cmd = 0;
    if (this.lit) {
      if (this.rev > 0.95 && k.revDeploy) n1Cmd = lo + (T.revN1 - lo) * clamp(k.revCmd || 0, 0, 1);
      else if (this.rev > 0.02) n1Cmd = lo; // reverser unlocked / in transit: idle interlock
      else n1Cmd = n1ForLever(k.lever, k.onGround, k.altFt);
      const n2Cmd = n2FromN1(n1Cmd);
      const accMax = 4 + 0.15 * Math.max(0, this.n2 - T.n2Idle);
      let n2dot = clamp((n2Cmd - this.n2) / 1.0, -8, accMax);
      if (this.n2 < T.n2Idle) {
        // start / relight: turbine + starter torque vs compressor drag (below ~22 % N2 it cannot self-accelerate;
        // ram air helps a windmilling relight)
        const aStart = 1.5 * sp + 0.05 * (this.n2 - 21) + 0.012 * (k.ias || 0);
        n2dot = Math.min(n2dot, aStart);
      }
      this.n2 = Math.max(0, this.n2 + n2dot * dt);
    } else {
      const motor = T.n2Motor * Math.min(1, sp);
      const tgt = Math.max(wind, motor);
      if (this.n2 < tgt) this.n2 = approach(this.n2, tgt, ((tgt - this.n2) / 5) * dt + 1e-4);
      else this.n2 = approach(this.n2, tgt, (0.11 * (this.n2 - tgt) + 0.25) * dt);
    }

    // --- fan (N1) ---
    const wind1 = clamp(0.1 * (k.ias || 0), 0, 35);
    const n1T = Math.max(n1FromN2(this.n2), this.lit ? 0 : wind1);
    this.n1 = lag(this.n1, n1T, n1T > this.n1 ? 0.6 : this.lit ? 0.8 : 2.0, dt);

    // --- reverser (hydraulic, stows / deploys in ~1.5 s) ---
    this.rev = approach(this.rev, k.revDeploy ? 1 : 0, dt / (k.revDeploy ? 1.2 : 1.6));

    // --- ITT ---
    if (this.lit) {
      const idleItt = ittSteady(T.n1Idle, k.oatC, k.altFt);
      let ittT;
      if (this.n2 < T.n2Idle - 1) {
        const s = clamp((this.n2 - 15) / (T.n2Idle - 15), 0, 1);
        ittT = 780 - (780 - idleItt) * Math.pow(s, 0.7);
      } else ittT = ittSteady(this.n1, k.oatC, k.altFt);
      this.itt = lag(this.itt, ittT, ittT > this.itt ? 1.2 : 2.5, dt);
    } else this.itt = lag(this.itt, k.oatC, this.n2 > 10 ? 8 : 45, dt);

    // --- fuel flow (pph) ---
    let ffT = 0;
    if (this.lit) {
      ffT = fuelFlowPph(this.n1, k.deltaT, k.thetaT) * this.ffScale;
      if (this.n2 < T.n2Idle) ffT = Math.max(ffT, (60 + 2.5 * this.n2) * this.ffScale);
    } else if (this.lightT > 0) ffT = 70 * this.ffScale; // start fuel flowing, waiting for the light-off
    this.ff = lag(this.ff, ffT, 0.6, dt);

    // --- oil ---
    this.oilPress = lag(this.oilPress, this._oilTarget(), 1.2, dt);
    const oilT = this.lit ? 55 + 0.3 * k.oatC + 35 * (this.n1 / 100) : k.oatC + Math.max(0, this.oilTempC - k.oatC) * 0.999;
    this.oilTempC = lag(this.oilTempC, oilT, oilT > this.oilTempC ? 150 : 600, dt);

    // --- thrust (N, + forward, - reverse / windmill drag) ---
    this.gross = this.lit ? this.maxThrust * n1ThrustFrac(this.n1, k.altFt) * (k.lapse ?? thrustLapse(k.sigma, k.mach)) : 0;
    let thrT;
    if (this.lit) thrT = this.gross * (1 - this.rev) - T.revEff * this.gross * this.rev;
    else thrT = -0.06 * (k.qbar || 0) * clamp(1 - this.n1 / 60, 0.3, 1); // windmilling / stopped engine drag
    this.thrust = lag(this.thrust, thrT, 0.25, dt);
    return this;
  }
}
