// Learjet 35A DC electrical system (simplified): 24 V NiCad battery (two in parallel, 37 Ah), two 30 V / 400 A
// engine-driven starter-generators regulated to 28.5 V (online above ~50 % N2 when not cranking), main DC bus,
// avionics bus behind the avionics master. The starter-generator draws its cranking current from the bus.
import { clamp } from '../util.js';

const CAPACITY_AH = 37;
const R_BAT = 0.009; // ohm (two batteries in parallel)
const V_REG = 28.5;
const GEN_CAP = 400; // A each

// Nominal bus loads (A at 28 V).
export const JET_LOADS = {
  base: 22, // annunciators, engine instruments, gyros, fuel computer, standby pumps
  avionics: 28,
  beacon: 3, strobe: 6, nav: 4, taxi: 8, landing: 16,
  panel: 5, // full brightness
  pitotHeat: 24,
  auxHyd: 45,
  ign: 3, // per exciter
};

export class JetElectrical {
  constructor() {
    this.soc = 0.95;
    this.busVolts = 0;
    this.batteryAmps = 0; // + charging, - discharging
    this.genAmps = [0, 0];
    this.genOnline = [false, false];
    this.loadAmps = 0;
    this.starterAmps = [0, 0];
  }

  reset(soc = 0.95, mode = 'cold') {
    this.soc = clamp(soc, 0, 1);
    this.genOnline = [mode !== 'cold', mode !== 'cold'];
    this.busVolts = mode !== 'cold' ? V_REG : 0;
    this.batteryAmps = 0;
    this.genAmps = [0, 0];
    this.starterAmps = [0, 0];
  }

  // Open circuit voltage vs state of charge (20 cells NiCad).
  get ocv() {
    const s = this.soc;
    return 23.4 + 2.4 * s - (s < 0.1 ? (0.1 - s) * 40 : 0);
  }

  // Is there enough power on the bus for a start of engine i (battery or the other generator)?
  canStart(sw, i) {
    return !!(this.genOnline[1 - i] || this.ext || (sw.battery && this.ocv > 21));
  }

  // sw: { battery, gen1, gen2 }, n2: [%, %], starter: [bool, bool], loads (A nominal at 28 V); ext: an extra regulated
  // source on the bus (APU generator / ground power, set by an aircraft deck: 777-9), counted like one generator
  update(dt, sw, n2, starter, loads, ext = false) {
    for (let i = 0; i < 2; i++) this.genOnline[i] = !!sw['gen' + (i + 1)] && n2[i] >= 50 && !starter[i];
    this.ext = !!ext;
    const nGen = (this.genOnline[0] ? 1 : 0) + (this.genOnline[1] ? 1 : 0) + (this.ext ? 1 : 0);
    for (let i = 0; i < 2; i++) this.starterAmps[i] = starter[i] ? 80 + 620 * clamp(1 - n2[i] / 52, 0, 1) : 0;
    const Ist = this.starterAmps[0] + this.starterAmps[1];
    const voc = this.ocv;
    const G = loads / 28;
    let V = 0, bat = 0;
    if (nGen > 0) {
      const taper = clamp((1 - this.soc) * 6, 0.05, 1);
      const chg = sw.battery ? clamp((V_REG - voc) / 0.06, 0, 80) * taper : 0;
      const total = G * V_REG + Ist + chg;
      const cap = GEN_CAP * nGen;
      V = clamp(V_REG - Math.max(0, total - cap) * 0.02, 18, V_REG);
      bat = sw.battery ? (V >= voc ? chg : (V - voc) / R_BAT) : 0;
      const gen = Math.max(0, G * V + Ist + Math.max(0, bat));
      for (let i = 0; i < 2; i++) this.genAmps[i] = this.genOnline[i] ? gen / nGen : 0;
      this.extAmps = this.ext ? gen / nGen : 0;
    } else if (sw.battery) {
      V = Math.max(0, (voc - Ist * R_BAT) / (1 + G * R_BAT));
      bat = -(G * V + Ist);
      this.genAmps[0] = this.genAmps[1] = 0;
    } else {
      this.genAmps[0] = this.genAmps[1] = 0;
    }
    this.busVolts = V;
    this.batteryAmps = bat;
    this.loadAmps = G * V;
    this.soc = clamp(this.soc + ((bat * dt) / 3600 / CAPACITY_AH) * (bat > 0 ? 0.9 : 1), 0, 1);
  }

  // Starter effectiveness from bus voltage (1 at ~24 V, more with a generator holding the bus up).
  starterPower(v = this.busVolts) {
    return clamp((v - 10) / 14, 0, 1.15);
  }
}
