// What the pilot feels: gusts that roll and pitch the aircraft, the head on its neck, buffet, runway roughness, outside camera.
import * as THREE from 'three';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const hash = (i, s) => { let h = Math.imul(i | 0, 374761393) ^ Math.imul(s, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1; };
export const noise1 = (x, s) => { const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10); return hash(i, s) * (1 - u) + hash(i + 1, s) * u; };

// Turbulence: a sum of eddies fixed in the moving air mass, so a fast aircraft meets the same bumps quicker and one wing tip
// meets another gust than the other. Eddy strength grows with (length)^(1/3) (Kolmogorov) up to a few hundred metres.
const EDDY = [[13, 3.0], [27, 3.9], [57, 4.9], [120, 5.4], [250, 6.3], [520, 6.0]].map(([L, a], i) => {
  const d = []; for (let c = 0; c < 3; c++) for (let j = 0; j < 3; j++) { const q = i * 2.4 + 0.7 + c * 0.7 + j * 1.047; d.push([Math.cos(q) / L, (0.35 * Math.sin(q * 1.7)) / L, Math.sin(q) / L, 11 + i * 9 + c * 3 + j]); }
  return { L, a: a / 10.2, d };
});
// r.m.s. gust speed (m/s) for the menu's 0..10 setting (2 = light, 5 = moderate, 8 = severe), wind (m/s) and height (m): thermals fade
// towards the ground, where the wind tumbling over trees and buildings takes over
export const gustSigma = (setting, agl, wind = 0) => setting <= 0 ? 0 : Math.hypot((0.1 * setting + 0.07 * setting * setting) * (0.4 + 0.6 * clamp(agl / 300, 0, 1)), 0.1 * wind * Math.min(1, setting / 2) * Math.exp(-Math.max(0, agl) / 250));
export class Turbulence {
  constructor(span = 11, length = 8) { this.b = span; this.l = length; this.t = 0; this.drift = [0, 0, 0]; this.gust = [0, 0, 0]; this.sum = [0, 0, 0]; this.w = EDDY.map((e) => [e.a / (1 + (0.9 * span / e.L) ** 2), 1]); } // eddies smaller than the wing average out over it
  _at(x, y, z, k, out) {
    out[0] = out[1] = out[2] = 0;
    for (let i = 0; i < EDDY.length; i++) { const d = EDDY[i].d, w = this.w[i][0] * k, wv = w * this.w[i][1];
      for (let j = 0; j < 9; j++) { const p = d[j]; out[(j / 3) | 0] += (j > 2 && j < 6 ? wv : w) * noise1(x * p[0] + y * p[1] + z * p[2], p[3]); } }
  }
  // sigma m/s; mean wind m/s; returns the gust velocity (world); this.gust = its rotation over the airframe (body rates, rad/s)
  update(dt, fm, sigma, wind, agl) {
    const D = this.drift, S = this.sum; for (let i = 0; i < 3; i++) D[i] += wind[i] * dt;
    this.t += dt; if (sigma < 0.01) { this.gust.fill(0); S.fill(0); return S; }
    for (let i = 0; i < EDDY.length; i++) this.w[i][1] = clamp(0.12 + agl / (0.9 * EDDY[i].L), 0, 1); // the ground stops vertical motion of large eddies
    const patch = 0.5 + 0.5 * noise1(this.t / 7, 5), K = sigma * (0.6 + 0.8 * patch * patch + 0.2 * patch); // it comes in patches
    const x = fm.pos[0] - D[0], y = fm.pos[1], z = fm.pos[2] - D[2]; this._at(x, y, z, K, S);
    const f = fm.forward, r = fm.right, u = [r[1] * -f[2] - r[2] * -f[1], r[2] * -f[0] - r[0] * -f[2], r[0] * -f[1] - r[1] * -f[0]], a = [0, 0, 0], c = [0, 0, 0], h = this.b * 0.3, l = this.l * 0.45, dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    this._at(x + r[0] * h, y + r[1] * h, z + r[2] * h, K, a); this._at(x - r[0] * h, y - r[1] * h, z - r[2] * h, K, c);
    const gz = -(dot(a, u) - dot(c, u)) / (2 * h);
    this._at(x - f[0] * l, y - f[1] * l, z - f[2] * l, K, a);
    const gx = (dot(a, u) - dot(S, u)) / l, gy = -(dot(a, r) - dot(S, r)) / l;
    const m = 0.5, near = fm.onGround ? 0 : clamp(agl / 10, 0, 1); [gx, gy, gz].forEach((g, i) => { this.gust[i] = near * clamp(g, -m, m); });
    return S;
  }
}

// metres above the smooth surface at a wheel: slab joints and long waves on tarmac, much rougher off it
export function roughness(x, z, surface, paved) {
  const s = x * 0.62 + z * 0.79, t = x * 0.79 - z * 0.62;
  if (paved) return 0.005 * noise1(s / 1.7, 71) + 0.009 * noise1(s / 7 + t / 23, 72) + 0.0035 * noise1(t / 1.3, 73);
  return 0.012 * noise1(s / 1.3, 74) + 0.022 * noise1(s / 4.7 + t / 9, 75) + 0.009 * noise1(t / 1.1, 76);
}

const _a = new THREE.Vector3(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const soft = (x, m) => m * Math.tanh(x / m); // eases into a limit instead of hitting it
// Head: a damped spring in the body frame, driven by the load at the seat (about 3 cm per g), and eyes that hold the horizon for a
// moment when the airframe turns. Outputs an offset (m) and small angles (rad).
export class Head {
  constructor() { this.x = new THREE.Vector3(); this.v = new THREE.Vector3(); this.acc = new THREE.Vector3(0, 9.81, 0); this.lag = new THREE.Vector3(); this.reset(); this.t = 0; }
  reset() { this.x.set(0, 0, 0); this.v.set(0, 0, 0); this.acc.set(0, 9.81, 0); this.lag.set(0, 0, 0); this.last = null; this.buffet = this.shake = this.beta = 0; this.slow = 9.81; }
  update(dt, fm, eye = null) {
    if (!(dt > 0)) return;
    const V = fm.vel, w = fm.w; this.t += dt; _q.set(...fm.q);
    // speed of the seat itself: in an airliner it sits 15 m ahead of the centre of gravity and feels every nod of the nose
    if (eye) _a.set(w[1] * eye.z - w[2] * eye.y, w[2] * eye.x - w[0] * eye.z, w[0] * eye.y - w[1] * eye.x).applyQuaternion(_q); else _a.set(0, 0, 0);
    const n0 = _a.x + V[0], n1 = _a.y + V[1], n2 = _a.z + V[2];
    if (this.last) {
      _a.set((n0 - this.last[0]) / dt, (n1 - this.last[1]) / dt + 9.81, (n2 - this.last[2]) / dt);
      if (_a.length() > 150) _a.setLength(9.81); // repositioned
      _a.applyQuaternion(_r.copy(_q).invert()); this.acc.lerp(_a, 1 - Math.exp(-dt * 20));
    }
    this.last = [n0, n1, n2];
    const W = 11, Z = 0.62, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
    const tx = -this.acc.x * 0.3, ty = -(this.acc.y - 9.81) * 0.37, tz = -this.acc.z * 0.45;
    for (let i = 0; i < n; i++) for (const [k, a] of [['x', tx], ['y', ty], ['z', tz]]) { this.v[k] += (a - W * W * this.x[k] - 2 * Z * W * this.v[k]) * h; this.x[k] += this.v[k] * h; }
    const e = Math.exp(-dt / 0.09); ['x', 'y', 'z'].forEach((k, i) => { this.lag[k] = this.lag[k] * e + w[i] * 0.09 * (1 - e); });
    this.slow += (this.acc.y - this.slow) * (1 - Math.exp(-dt * 2.5)); const jolt = Math.abs(this.acc.y - this.slow) / 9.81; this.shake = Math.max(jolt, this.shake * Math.exp(-dt * 7)); // g, for the sound
    // buffet: separated flow on the wing, spoilers, and wheels rolling
    let st = 0, m = 0; for (const s of fm.surfaces) if (s.side) { st += s.stalled || 0; m++; if (!fm.onGround && s.stallNow) st += 0.35 * clamp((Math.abs(s.alpha) / s.stallNow - 0.86) / 0.14, 0, 1); }
    const sp = Math.hypot(...V), q = clamp(sp / 60, 0, 1.6);
    const want = fm.crashed ? 0 : fm.onGround ? 0.42 * clamp(sp / 55, 0, 1) : clamp(st / Math.max(1, m), 0, 1) * q + 0.18 * (fm.speedbrakePos || 0) * q;
    this.buffet += (want - this.buffet) * (1 - Math.exp(-dt * 7));
  }
  // apply to a camera already placed at the eye; k = strength (0 off, 1 normal)
  apply(cam, bodyQ, k, eng = 0) {
    if (k <= 0) return;
    const t = this.t, b = this.buffet * 0.0045, X = this.x, L = this.lag;
    _a.set(soft(X.x, 0.05) + b * 0.6 * noise1(t * 15, 1) + eng * noise1(t * 27, 2), soft(X.y, 0.06) + b * noise1(t * 17, 3) + eng * noise1(t * 31, 4), soft(X.z, 0.07)).multiplyScalar(k);
    cam.position.add(_a.applyQuaternion(bodyQ));
    _e.set((X.y * 0.2 + b * 0.5 * noise1(t * 13, 5) - soft(L.x, 0.02)) * k, -soft(L.y, 0.02) * k, (-X.x * 0.5 + b * 0.5 * noise1(t * 11, 6) - soft(L.z, 0.035)) * k);
    _r.copy(bodyQ).multiply(_q.setFromEuler(_e)).multiply(_q.copy(bodyQ).invert()); cam.quaternion.premultiply(_r);
  }
}

// Outside follow camera: swings round behind the aircraft with a little delay and is carried along by a soft spring, so gusts, flares
// and turns move the aircraft in the picture
export class Chase {
  constructor() { this.reset(); }
  reset() { this.dir = null; this.roll = 0; this.pull = 0; this.last = null; this.x = [0, 0, 0]; this.v = [0, 0, 0]; }
  update(dt, fm, dist, up, cam, clampGround, k = 1) { // k = strength of the movement (settings: Kafa hareketi)
    const f = fm.forward, p = fm.pos, V = fm.vel, sp = Math.hypot(...V), w = clamp((sp - 15) / 25, 0, 1) * 0.6;
    const T = [0, 1, 2].map((i) => f[i] * (1 - w) + (w * V[i]) / Math.max(sp, 1)); T[1] *= 0.75;
    const n = Math.hypot(...T) || 1; for (let i = 0; i < 3; i++) T[i] /= n;
    if (!this.dir) this.dir = T.slice(); else {
      const k = 1 - Math.exp(-dt * 2.6); let m = 0; for (let i = 0; i < 3; i++) { this.dir[i] += (T[i] - this.dir[i]) * k; m += this.dir[i] ** 2; }
      m = Math.sqrt(m); if (m < 0.05) this.dir = T.slice(); else for (let i = 0; i < 3; i++) this.dir[i] /= m;
    }
    const d = this.dir, o = [0, 0, 0];
    if (dt > 0) {
      const L = this.last || V, a = [0, 1, 2].map((i) => clamp((V[i] - L[i]) / dt, -40, 40)); this.last = [...V];
      this.pull += (clamp(a[0] * d[0] + a[1] * d[1] + a[2] * d[2], -8, 8) - this.pull) * (1 - Math.exp(-dt * 1.4));
      const W = 4, g = dist * 0.045 * W * W / 9.81, m = Math.max(1, Math.ceil(dt / 0.02)), h = dt / m; // 4.5 % of the distance per g
      for (let j = 0; j < m; j++) for (let i = 0; i < 3; i++) { this.v[i] += (-a[i] * g - W * W * this.x[i] - 1.4 * W * this.v[i]) * h; this.x[i] += this.v[i] * h; }
    }
    const R = fm.right, bank = Math.asin(clamp(-R[1], -1, 1)); this.roll += (bank * 0.16 - this.roll) * (1 - Math.exp(-dt * 2.2));
    const along = this.x[0] * d[0] + this.x[1] * d[1] + this.x[2] * d[2]; for (let i = 0; i < 3; i++) o[i] = p[i] + k * soft(this.x[i] - along * d[i], dist * 0.08); // (forwards it is the distance that changes)
    const D = dist * (1 + 0.018 * k * this.pull), hz = Math.hypot(d[0], d[2]);
    const c = clampGround([o[0] - d[0] * D, o[1] - d[1] * D + up * (0.35 + 0.65 * hz), o[2] - d[2] * D], 1.5);
    cam.position.set(...c); cam.up.set(0, 1, 0); cam.lookAt(o[0] + f[0] * dist * 0.25, o[1] + up * 0.24 + f[1] * dist * 0.15, o[2] + f[2] * dist * 0.25); cam.rotateZ(-this.roll);
  }
}

// Keys and gamepad as a hand on the stick: the deflection eases in and out without a jerk, quicker in a light aircraft than in a heavy
// one, and a held key asks for a pull, a roll rate and a rudder that suit the speed. Aerobatic aircraft keep full travel.
export class Hands {
  constructor(spec, aerobatic = !!spec.aerobatic) {
    const lg = Math.log10(Math.max(0.6, (spec.mass || 1000) / 1000)), W = (spec.surfaces || []).filter((s) => !s.vertical), sum = (f) => W.reduce((a, s) => a + f(s), 0);
    this.free = aerobatic; this.w = clamp(12 - 3.2 * lg, 6, 12); this.fine = clamp(0.35 + 0.25 * lg, 0.35, 0.8); // full deflection after about 0.4 s in a trainer, 0.7 s in an airliner; a short tap is a small correction
    this.v0 = Math.max((spec.vSpeeds?.vs || 51) * Math.sqrt(clamp(2.9 - lg, 1.15, 2.9)), 1.08 * (spec.vSpeeds?.vr || 0)); // kt: faster than this a held key keeps the same g (about 2.9 light, 1.7 airliner)
    this.rate = (clamp(50 - 20 * lg, 13, 50) * Math.PI) / 180; // roll rate of a held key, rad/s
    this.nod = (clamp(12 - 5 * lg, 3, 12) * Math.PI) / 180; // pitch rate at which the hand eases off, rad/s
    this.helix = (0.42 * sum((s) => s.area * Math.abs(s.pos[0]) * Math.abs(s.aileron || 0))) / Math.max(1, sum((s) => ((6.28 * s.AR) / (s.AR + 2)) * s.area * s.pos[0] ** 2)); // full-aileron roll rate per m/s
    this.reset();
  }
  reset() { this.k = [0, 1, 2].map(() => [0, 0]); this.p = [0, 1, 2].map(() => [0, 0]); this.out = [0, 0, 0]; this.air = 9; this.held = this.was = 0; }
  _ease(s, to, w, dt) { const a = s[0] - to, b = s[1] + w * a, e = Math.exp(-w * dt); s[0] = to + (a + b * dt) * e; s[1] = (b - w * (a + b * dt)) * e; return s[0]; } // critically damped
  // keys / pad: [pitch, roll, yaw] -1..1 (+ = pull, right, right); kt = indicated airspeed, tas m/s, q = pitch rate (rad/s, + = up)
  update(dt, keys, pad, kt, tas, q0 = 0, ground = false) {
    this.air = ground ? 0 : this.air + dt; // seconds since the wheels left the ground
    const q = (v) => (this.free ? 1 : Math.min(1, (v / Math.max(kt, 1)) ** 2)), roll = this.free ? 1 : Math.min(1, this.rate / Math.max(1e-3, this.helix * tas));
    this.held = keys[0] && keys[0] === this.was ? this.held + dt : 0; this.was = keys[0];
    const part = this.free && !keys[2] ? 0.5 + 0.5 * clamp((this.held - 0.3) / 1.2, 0, 1) : 1; // aerobatic: half travel at once, the stop after 1.5 s, or the wing would stall at every pull; with rudder (flick roll, spin) all of it at once
    for (let i = 0; i < 3; i++) {
      const x = this._ease(this.k[i], keys[i] * (i ? 1 : part), this.w * (keys[i] ? 1 : i || !this.free ? 1.35 : 0.7), dt), r = clamp((Math.abs(pad[i]) - 0.09) / 0.88, 0, 1) * Math.sign(pad[i]), y = this._ease(this.p[i], r * (0.5 + 0.5 * r * r), 22, dt);
      let v = clamp(x * (this.fine + (1 - this.fine) * x * x) + y, -1, 1);
      if (i === 0) v *= Math.max(this.free ? clamp((this.air - 2) / 2, 0, 1) : 0, clamp(1.6 - (0.8 * q0 * Math.sign(v)) / this.nod, 0.25, 1)); // a steady rotation at take-off, not a leap
      this.out[i] = Math.abs(v) < 1e-4 ? 0 : v * (i === 1 ? roll : i === 0 && v < 0 ? q(this.v0 * 0.8) : q(this.v0));
    }
    return this.out;
  }
}
