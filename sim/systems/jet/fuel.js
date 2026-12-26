// Learjet 35A fuel (simplified): per side one integral wing tank + one tip tank. Tip fuel drains by gravity into
// the wing tank as wing fuel is used. Each engine feeds from its own wing; with CROSSFEED open both engines draw
// from the heavier side. Quantities in lbs (Jet-A ~6.7 lb/gal).
import { clamp } from '../util.js';

export const WING_CAP = 1700; // lbs usable per wing tank (default; scaled to spec.maxFuel by JetSystems)
export const TIP_CAP = 1300; // lbs usable per tip tank
export const SIDE_CAP = WING_CAP + TIP_CAP;
export const TOTAL_CAP = 2 * SIDE_CAP; // 6000 lbs usable
export const LB_PER_GAL = 6.7;
export const LOW_FUEL_LBS = 400; // FUEL LO light (wing tank)
const TRANSFER = 2.0; // lb/s max tip -> wing gravity flow

export class JetFuel {
  // totalCap: usable lbs of all four tanks (wing / tip split like the real airplane, 57 / 43 %)
  constructor(totalCap = TOTAL_CAP) {
    this.wingCap = (totalCap / 2) * (WING_CAP / SIDE_CAP);
    this.tipCap = totalCap / 2 - this.wingCap;
    this.sideCap = this.wingCap + this.tipCap;
    this.totalCap = 2 * this.sideCap;
    this.wing = [0, 0];
    this.tip = [0, 0];
    this.used = 0;
  }

  reset(totalLbs = 4000) {
    const half = clamp(totalLbs, 0, this.totalCap) / 2;
    this.setSide(0, half);
    this.setSide(1, half);
    this.used = 0;
  }

  setSide(i, lbs) {
    lbs = clamp(+lbs || 0, 0, this.sideCap);
    this.wing[i] = Math.min(lbs, this.wingCap);
    this.tip[i] = lbs - this.wing[i];
  }

  side(i) {
    return this.wing[i] + this.tip[i];
  }

  get total() {
    return this.side(0) + this.side(1);
  }

  // Tank side engine i draws from.
  source(i, crossfeed) {
    if (!crossfeed) return i;
    return this.side(0) >= this.side(1) ? 0 : 1;
  }

  // Fuel available at engine i's pump.
  available(i, crossfeed) {
    const s = this.source(i, crossfeed);
    return this.wing[s] > 0.05 || this.tip[s] > 0.05 || (crossfeed && this.side(1 - s) > 0.05);
  }

  // pph: [engine 1, engine 2] actual burn
  update(dt, pph, crossfeed) {
    for (let i = 0; i < 2; i++) {
      const x = Math.min(this.tip[i], Math.max(0, this.wingCap - this.wing[i]), TRANSFER * dt);
      this.tip[i] -= x;
      this.wing[i] += x;
    }
    for (let i = 0; i < 2; i++) {
      let need = (Math.max(0, pph[i]) / 3600) * dt;
      const s = this.source(i, crossfeed);
      for (const side of crossfeed ? [s, 1 - s] : [s]) {
        const fromWing = Math.min(need, this.wing[side]);
        this.wing[side] -= fromWing;
        need -= fromWing;
        const fromTip = Math.min(need, this.tip[side]);
        this.tip[side] -= fromTip;
        need -= fromTip;
        this.used += fromWing + fromTip;
        if (need <= 0) break;
      }
    }
  }
}
