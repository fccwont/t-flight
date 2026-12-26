// Shared helpers for the landing / crash tests: closed-loop runs that keep going after fm.crashed
// (the wreck is still simulated until it comes to rest), approach setups and measurements.
import { makeSim, KT, DEG, TE } from './harness.mjs';

// Advance `seconds` at 60 Hz frames x 4 substeps (240 Hz). pilot(t) is called each frame.
// Returns { nan, maxSpeedAfter(t0) } bookkeeping.
export function fly(sim, seconds, pilot, onStep) {
  const { fm, sys, env } = sim;
  const out = { nan: false, t: 0 };
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    const t = i / 60;
    out.t = t;
    if (pilot && pilot(t) === false) break;
    sys.update(1 / 60, env);
    for (let k = 0; k < 4; k++) {
      fm.step(1 / 240, env);
      if (onStep) onStep(t);
    }
    if (![...fm.pos, ...fm.vel, ...fm.w, ...fm.q].every(Number.isFinite)) { out.nan = true; break; }
  }
  return out;
}

// Final approach a few cm above the runway: speed kt, sink rate fpm, pitch attitude deg, flaps 0..1.
export function approach(fpm, { kt = 55, pitch = 4, flaps = 1, h = 0.06, x = 0, surface = 'asphalt', bank = 0, rollRate = 0, throttle = 0 } = {}) {
  const sim = makeSim({ surface });
  const { fm, sys } = sim;
  const V = kt / KT;
  const gamma = -Math.asin(fpm / 196.85 / V) / DEG;
  fm.controls.flaps = flaps;
  fm.reset([x, 1.32 + h, 600], 0, V, false, pitch, gamma);
  sys.reset('air');
  fm.flap = flaps;
  fm.controls.flaps = flaps;
  sys.set('engine.throttle', throttle);
  if (bank) fm.q = TE.quat.multiply(fm.q, TE.quat.fromAxisAngle([0, 0, 1], bank * DEG)); // + = left wing down
  fm.w[2] = rollRate;
  return sim;
}

// Height (m) of the lowest main-wheel tire bottom above the ground.
export function mainWheelHeight(sim) {
  const { fm, env } = sim;
  let h = Infinity;
  for (const j of [1, 2]) {
    const r = TE.quat.rotate(fm.q, fm._gearPos[j]);
    const p = [fm.pos[0] + r[0], fm.pos[1] + r[1], fm.pos[2] + r[2]];
    h = Math.min(h, p[1] - env.groundAt(p[0], p[2]).height);
  }
  return h;
}

export const bodyUpY = (fm) => TE.quat.rotate(fm.q, [0, 1, 0])[1];
export const events = (fm, type, part) => fm.events.filter((e) => e.type === type && (!part || e.part === part));
export const groundSpeedKt = (fm) => Math.hypot(fm.vel[0], fm.vel[2]) * KT;
