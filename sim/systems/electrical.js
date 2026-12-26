// 28 V electrical system: 24 V lead-acid battery (12.75 Ah), 60 A belt-driven alternator with voltage
// regulator (28.2 V), main bus, avionics bus (avionics master), load list, ammeter (battery current).
import { clamp } from './util.js';

const CAPACITY_AH = 12.75;
const R_INT = 0.028; // ohm, battery internal resistance (discharge)
const R_CHG = 0.09; // ohm, charge acceptance
const V_REG = 28.2;

// Nominal currents (A at 28 V) of the bus loads.
export const LOADS = {
  base: 1.6, // annunciators, engine instruments, turn coordinator, clock
  fuelPump: 3.0,
  beacon: 1.6, strobe: 2.4, nav: 2.0, taxi: 4.8, landing: 6.8,
  panel: 1.6, // at full brightness
  pitotHeat: 7.5,
  avionics: 2.2, // avionics bus base (audio panel, fan)
  nav1: 1.6, nav2: 1.6, com: 0, adf: 0.8, xpdr: 1.6, ap: 1.4, gps: 1.0,
  flapMotor: 9,
};

export class Electrical {
  constructor() {
    this.soc = 1; // battery state of charge 0..1
    this.busVolts = 0;
    this.batteryAmps = 0; // + charging, - discharging (ammeter)
    this.altAmps = 0;
    this.loadAmps = 0;
    this.starterAmps = 0;
    this.altOnline = false;
  }

  reset(soc = 1) {
    this.soc = clamp(soc, 0, 1);
  }

  // Battery open-circuit voltage vs state of charge (24 V nominal, 12 cells).
  get ocv() {
    const s = this.soc;
    return 23.0 + 2.6 * s - (s < 0.15 ? (0.15 - s) * 40 : 0);
  }

  // sw: { battery, alternator }, rpm, loadsNominal (A at 28 V), starter: { on, rpm }
  update(dt, sw, rpm, loadsNominal, starter) {
    if (!sw.battery) {
      // C172SP split master: the alternator field is fed through the BAT side - no battery, no bus.
      this.busVolts = 0;
      this.batteryAmps = 0;
      this.altAmps = 0;
      this.loadAmps = 0;
      this.starterAmps = 0;
      this.altOnline = false;
      // self-discharge is negligible
      return;
    }
    const voc = Math.max(0, this.ocv);
    const rInt = R_INT * (1 + 1.5 * (1 - this.soc));
    // Alternator: needs excitation (field via master) and rpm; full 60 A above ~1400 engine rpm, ~30 A at idle.
    const altCap = sw.alternator ? 60 * clamp((rpm - 500) / 900, 0, 1) : 0;
    const G = loadsNominal / 28; // bus loads behave resistively
    const starterI = (v) => (starter.on ? Math.max(0, (260 * (1 - starter.rpm / 380) + 40) * clamp(v / 24, 0, 1.1)) : 0);
    // Solve the bus voltage V where alternator current = loads + battery charge current (bisection).
    const taper = clamp((1 - this.soc) * 8, 0.05, 1); // charge acceptance falls as the battery fills
    const net = (v) => {
      const alt = altCap * clamp((V_REG + 0.1 - v) / 0.2, 0, 1);
      const bat = v > voc ? ((v - voc) / R_CHG) * taper : (v - voc) / rInt;
      return alt - G * v - starterI(v) - bat;
    };
    let lo = 0, hi = 32;
    for (let i = 0; i < 40; i++) {
      const mid = 0.5 * (lo + hi);
      if (net(mid) > 0) lo = mid;
      else hi = mid;
    }
    const v = 0.5 * (lo + hi);
    this.busVolts = v;
    this.batteryAmps = v > voc ? ((v - voc) / R_CHG) * taper : (v - voc) / rInt;
    this.loadAmps = G * v;
    this.starterAmps = starterI(v);
    this.altAmps = Math.max(0, this.loadAmps + this.starterAmps + this.batteryAmps);
    this.altOnline = altCap > 1 && this.altAmps > 0.5;
    this.soc = clamp(this.soc + (this.batteryAmps * dt) / 3600 / CAPACITY_AH * (this.batteryAmps > 0 ? 0.85 : 1), 0, 1);
  }
}
