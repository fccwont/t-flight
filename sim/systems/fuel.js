// C172SP fuel system: two wing tanks (28 gal each, 26.5 usable), LEFT/BOTH/RIGHT selector, shutoff valve,
// a small reservoir/line volume between the selector and the engine-driven pump, aux (electric) pump.
import { clamp } from './util.js';

export const USABLE = 26.5; // gal per tank
export const UNUSABLE = 1.5;
const LINE_CAP = 0.07; // gal in the reservoir + lines (engine runs ~25 s on it after the valve closes)

export class FuelSystem {
  constructor() {
    this.left = 20;
    this.right = 20;
    this.line = LINE_CAP;
    this.pressure = 0; // psi at the servo
  }

  reset(left = 20, right = 20) {
    this.left = clamp(left, 0, USABLE);
    this.right = clamp(right, 0, USABLE);
    this.line = LINE_CAP;
  }

  // Fraction (0..1) of the demanded flow that can be delivered this frame.
  // engPump: engine-driven pump turning fast enough; auxPump: electric pump powered & on.
  supply(state, engPump, auxPump) {
    const pressurised = engPump || auxPump;
    this.pressure = (engPump ? 25 : 0) + (auxPump ? 6 : 0);
    if (!pressurised) return 0;
    return clamp(this.line / 0.012, 0, 1); // sputters as the line runs dry
  }

  // Move fuel: gravity feed from the selected tanks into the line, then burn `gph` for dt seconds.
  update(dt, state, gph) {
    const sel = state.fuel.selector;
    const open = state.fuel.shutoff;
    const useL = open && (sel === 'LEFT' || sel === 'BOTH') && this.left > 0;
    const useR = open && (sel === 'RIGHT' || sel === 'BOTH') && this.right > 0;
    const space = LINE_CAP - this.line;
    if (space > 0 && (useL || useR)) {
      let flow = Math.min(space, (60 / 3600) * dt); // gravity feed up to ~60 gph
      if (useL && useR) {
        const half = flow / 2;
        const l = Math.min(half, this.left), r = Math.min(half, this.right);
        this.left -= l;
        this.right -= r;
        flow = l + r;
      } else if (useL) {
        flow = Math.min(flow, this.left);
        this.left -= flow;
      } else {
        flow = Math.min(flow, this.right);
        this.right -= flow;
      }
      this.line += flow;
    }
    this.line = Math.max(0, this.line - (gph / 3600) * dt);
  }

  get total() {
    return this.left + this.right;
  }
}
