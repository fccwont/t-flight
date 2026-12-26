// Lycoming IO-360-L2A (180 hp, fuel injected) driving a fixed-pitch propeller.
// This module computes the combustion side: manifold pressure, air & fuel flow, mixture (equivalence ratio),
// combustion power, ignition/starting logic, temperatures and oil pressure. The rotating-mass balance
// (engine torque vs prop torque, friction, starter) lives in flight/fdm.js (fm.enginePower / fm.starterTorque).
import { clamp, lag, noise, isaPressureInHg, cToF, smoothstep } from './util.js';

const MDOT_REF = 0.147; // kg/s air at 2700 rpm, 29.92 inHg, 15 C (full power)
const K_MAP = 0.0217 / 2700; // throttle-body flow restriction vs rpm
const A_IDLE = 0.012; // throttle plate leakage area at the idle stop (fraction of full open)
const FAR_STOICH = 0.0667;
const FAR_RICH_SL = 0.0845; // full-rich fuel/air ratio at sea level (servo meters too rich at altitude)
const K_IND = 1.06; // indicated power scale
const PUMP_LOSS = 0.3; // pumping loss fraction at full vacuum and 2700 rpm
export const FAR = { stoich: FAR_STOICH };

// Throttle plate effective flow area 0..1 (butterfly valve: slow at first, ~linear in the middle).
export const throttleArea = (t) => A_IDLE + (1 - A_IDLE) * (1 - Math.cos(clamp(t, 0, 1) * Math.PI / 2)) ** 0.9;

// Manifold pressure (inHg) from orifice flow balance: A*sqrt(Pa - M) = k*M*rpm.
export function manifoldPressure(throttle, rpm, pAmb) {
  if (rpm < 5) return pAmb;
  const r = (K_MAP * rpm) / throttleArea(throttle);
  return (-1 + Math.sqrt(1 + 4 * r * r * pAmb)) / (2 * r * r);
}

// Power factor vs equivalence ratio phi (1 = stoichiometric). Best power ~ phi 1.18 (~100 F rich of peak EGT).
export function mixturePower(phi) {
  if (phi <= 0.55 || phi >= 2.05) return 0;
  if (phi >= 1.18) return Math.max(0, 1 - 1.5 * (phi - 1.18) ** 2);
  if (phi >= 0.8) return 1 - 0.9 * (1.18 - phi) ** 2;
  return 0.87 * ((phi - 0.55) / 0.25);
}

// EGT rise factor vs phi: peaks at stoichiometric.
const egtShape = (phi) => Math.max(0.2, 1 - 1.1 * Math.abs(phi - 1) ** 1.3);
// CHT factor: peaks slightly rich of peak EGT.
const chtShape = (phi) => Math.max(0.3, 1 - 0.8 * (phi - 1.06) ** 2);

export class Engine {
  constructor() {
    this.reset('cold');
  }

  reset(mode, oatC = 15) {
    const tAmbF = cToF(oatC);
    this.running = mode !== 'cold';
    this.catchTimer = 0;
    this.prime = 0; // fuel wetting the intake ports / cylinders (cold start), ~ seconds of pump priming / 4
    this.intakeWarm = mode === 'cold' ? 0 : 1;
    this.egt = mode === 'cold' ? tAmbF : mode === 'air' ? 1400 : 1000;
    this.cht = mode === 'cold' ? tAmbF : mode === 'air' ? 350 : 220;
    this.oilTemp = mode === 'cold' ? tAmbF : mode === 'air' ? 190 : 150;
    this.oilPress = mode === 'cold' ? 0 : mode === 'air' ? 75 : 45;
    this.map = 29.92;
    this.fuelFlow = 0; // gph
    this.phi = 0;
    this.power = 0;
    this.rough = 0;
    this.t = 0;
    this.load = 0;
    this.dieReason = '';
  }

  // inp: { rpm, throttle, mixture, mags (0..4), altFt, oatC, ias (kt), rho, fuelSupply (0..1 fraction deliverable),
  //        pumpPrime (bool: aux pump pressurising, engine not turning), crashed, cranking,
  //        disabled (prop strike / seized: cannot run) }
  // returns { power (fm.enginePower), fuelFlowGph }
  update(dt, inp) {
    this.t += dt;
    const { rpm, mixture } = inp;
    const pAmb = isaPressureInHg(inp.altFt);
    const tK = inp.oatC + 273.15;
    const map = manifoldPressure(inp.throttle, rpm, pAmb);
    this.map = rpm > 5 ? map : pAmb;
    // Air mass flow (volumetric efficiency folded into MDOT_REF)
    const mdot = MDOT_REF * (map / 29.92) * (rpm / 2700) * (288.15 / tK) ** 0.5;
    // Servo fuel metering: full-rich F/A grows as density drops (needs leaning above ~3000 ft)
    const farRich = FAR_RICH_SL * Math.sqrt(1.225 / Math.max(0.3, inp.rho));
    const supply = clamp(inp.fuelSupply, 0, 1);
    const farMix = farRich * clamp(mixture, 0, 1) * supply;
    // Priming: aux fuel pump + mixture open with the engine not turning sprays fuel into the intake ports.
    if (inp.pumpPrime && supply > 0 && mixture > 0.05 && rpm < 60) this.prime += 0.25 * mixture * dt;
    if (inp.cranking && mixture > 0.05 && supply > 0) this.prime += 0.06 * mixture * dt; // cranking also wets the ports
    if (rpm > 60) this.prime = Math.max(0, this.prime - (this.running ? 0.4 : 0.12) * dt);
    else this.prime = Math.max(0, this.prime - 0.01 * dt); // slow evaporation
    // Cold intake / cylinders vaporise poorly: the effective mixture is leaner until things warm up
    const warm = Math.max(this.intakeWarm, smoothstep(60, 250, this.cht));
    const vap = 0.5 + 0.5 * warm;
    const farPrime = rpm > 60 ? 0.06 * Math.min(this.prime, 3) : 0;
    const phi = ((farMix + farPrime) * vap) / FAR_STOICH;
    this.phi = phi;

    // Ignition
    const mags = inp.mags | 0;
    const magsOn = mags > 0 && !inp.crashed && !inp.disabled;
    const fireable = magsOn && rpm > 60 && phi > 0.55 && phi < 2.05;
    if (this.running) {
      if (!fireable || rpm < 150) {
        this.running = false;
        this.dieReason = inp.disabled ? 'prop strike' : !magsOn ? 'magnetos off' : phi <= 0.55 ? (supply < 0.6 ? 'fuel starvation' : 'too lean / idle cutoff') : phi >= 2.05 ? 'too rich' : 'stalled';
      }
    } else {
      const startable = fireable && phi > 0.7 && phi < 1.95;
      this.catchTimer = startable ? this.catchTimer + dt : Math.max(0, this.catchTimer - dt);
      if (this.catchTimer > 0.7) {
        this.running = true;
        this.catchTimer = 0;
        this.dieReason = '';
      }
    }
    if (this.running) this.intakeWarm = Math.min(1, this.intakeWarm + dt / 8);
    else this.intakeWarm = Math.max(smoothstep(60, 250, this.cht), this.intakeWarm - dt / 300);

    // Power
    let power = 0;
    this.rough = 0;
    if (this.running) {
      const magFactor = mags === 3 || mags === 4 ? 1 : 0.935; // single magneto: slower flame front, ~75 rpm drop
      const ind = K_IND * (mdot / MDOT_REF) * mixturePower(phi) * magFactor;
      const pump = PUMP_LOSS * clamp((pAmb - map) / 29.92, 0, 1) * (rpm / 2700);
      // Roughness: too lean, too rich, sputtering supply, single mag, cold
      this.rough = clamp(Math.max(0, (0.8 - phi) / 0.25) + Math.max(0, (phi - 1.7) / 0.35) + (1 - supply) * 2 + (mags === 1 || mags === 2 ? 0.08 : 0) + (1 - vap) * 0.3, 0, 1);
      const shake = 1 - this.rough * 0.45 * (0.5 + 0.5 * noise(this.t * 6, 3));
      power = Math.max(0, ind * shake - pump);
    }
    this.power = power;
    this.load = clamp(power / 1.0, 0, 1.1);

    // Fuel flow (what the injectors deliver): engine flow, or priming flow
    let fuelKgS = 0;
    if (rpm > 60) fuelKgS = mdot * farMix;
    if (inp.pumpPrime && rpm < 60 && mixture > 0.05 && supply > 0) fuelKgS = 0.0028 * mixture; // ~3.7 gph indication
    this.fuelFlow = (fuelKgS / 2.72) * 3600;

    // Temperatures (deg F) and oil pressure
    const tAmbF = cToF(inp.oatC);
    const iasK = Math.max(0, inp.ias || 0);
    const cool = clamp(1.25 - 0.25 * (iasK / 110), 0.85, 1.3) * (rpm > 100 ? 1 : 0.6);
    if (this.running) {
      const egtT = tAmbF + (1280 + 200 * this.load - tAmbF) * egtShape(phi) * (0.85 + 0.15 * clamp(rpm / 2400, 0, 1));
      this.egt = lag(this.egt, egtT, 6, dt);
      const chtT = tAmbF + 370 * Math.pow(clamp(this.load, 0.02, 1.1), 0.6) * chtShape(phi) * cool + 40 * clamp(rpm / 2700, 0, 1);
      this.cht = lag(this.cht, chtT, 100, dt);
      const oilT = tAmbF + 110 + 75 * this.load * cool;
      this.oilTemp = lag(this.oilTemp, Math.max(oilT, tAmbF), 280, dt);
    } else {
      this.egt = lag(this.egt, tAmbF, rpm > 200 ? 25 : 90, dt);
      this.cht = lag(this.cht, tAmbF, rpm > 200 ? 200 : 900, dt);
      this.oilTemp = lag(this.oilTemp, tAmbF, 1500, dt);
    }
    const visc = clamp((140 - this.oilTemp) / 100, 0, 0.6); // cold oil = higher pressure
    const opT = rpm < 50 ? 0 : clamp((15 + 70 * clamp((rpm - 300) / 1700, 0, 1)) * (1 + visc), 0, 115);
    this.oilPress = lag(this.oilPress, opT, 0.8, dt);
    return { power, fuelFlowGph: this.fuelFlow };
  }
}
