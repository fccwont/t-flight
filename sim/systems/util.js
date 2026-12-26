// Small shared helpers for the systems modules (pure JS, no three.js).
export const DEG = Math.PI / 180;
export const FT = 3.28084; // feet per meter
export const NM = 1852; // meters per nautical mile
export const KT = 1.94384; // knots per m/s
export const GAL_KG = 2.72; // kg per US gallon of avgas

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const approach = (x, target, rate) => x + clamp(target - x, -rate, rate);
// First-order lag with time constant tau (s).
export const lag = (x, target, tau, dt) => (tau <= 0 ? target : x + (target - x) * (1 - Math.exp(-dt / tau)));
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
// Wrap angle (deg) to (-180, 180] and [0, 360).
export const wrap180 = (a) => {
  a = ((a + 180) % 360 + 360) % 360 - 180;
  return a === -180 ? 180 : a;
};
export const wrap360 = (a) => ((a % 360) + 360) % 360;

// Bearing (deg true, 0 = north = -Z) from (x0, z0) to (x1, z1).
export const bearing = (x0, z0, x1, z1) => wrap360(Math.atan2(x1 - x0, -(z1 - z0)) / DEG);

// ISA atmosphere helpers (altitude in feet).
export const isaPressureInHg = (hft) => 29.92126 * Math.pow(Math.max(0.05, 1 - 6.87559e-6 * hft), 5.25588);
export const isaTempC = (hft) => 15 - 0.0019812 * hft;
// Altitude (ft) shown by an altimeter set to `baro` (inHg) at static pressure p (inHg).
export const altimeterFt = (p, baro) => 145442.16 * (1 - Math.pow(p / baro, 0.190263));
export const cToF = (c) => c * 1.8 + 32;

// Deterministic smooth noise in [-1, 1] (sum of incommensurate sines).
export const noise = (t, seed = 0) =>
  (Math.sin(t * 1.7 + seed * 12.9898) * 0.5 + Math.sin(t * 3.1 + seed * 78.233 + 1.3) * 0.3 + Math.sin(t * 7.3 + seed * 3.7 + 2.1) * 0.2);

const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..',
  M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...',
  8: '---..', 9: '----.',
};
export const morse = (id) =>
  String(id || '')
    .toUpperCase()
    .split('')
    .map((ch) => MORSE[ch] || '')
    .filter(Boolean)
    .join(' ');
