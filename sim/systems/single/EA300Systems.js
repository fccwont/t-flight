// Extra 300L: TutorSystems (propeller lever, breakers, accelerometer with min / max pointers) with the Extra's own fuel system
// (acro + centre tank and wing tanks, one selector handle), key switch with START, 12 V bus, developed spin and snap roll.
// Handbook sections 2, 4, 7: the wing tanks must be empty for aerobatics, so a reset fills the acro + centre tank first; the
// stall warning horn needs the master switch, the oil pressure / rpm / manifold gauges are fed electrically or direct.
// State: fuel.selector 'OFF' | 'ACRO' | 'WING', engine.prop 0..1, smoke.{arm, on}, cb { name: true = in }, gMax, gMin.
import { clamp } from '../util.js';
import { TutorSystems } from './TutorSystems.js';
import { JetFuel } from '../jet/fuel.js';

const LB_KG = 0.45359237, SEL = ['OFF', 'ACRO', 'WING'];
const LOW_ACRO = 9; // litres left when the acro gauge enters its red mark

class AcroFuel extends JetFuel { // side 0 = acro + centre, side 1 = wings
  constructor(capKg) {
    const cap = [capKg.inner / LB_KG, capKg.wing / LB_KG]; super(cap[0] + cap[1]);
    this.cap = cap; this.tipCap = 0; this.totalCap = cap[0] + cap[1]; this.sideCap = Math.max(...cap); this.wingCap = this.sideCap; this.dead = [(5.5 * 0.72) / LB_KG, 0]; // 45.5 of 51 L usable
  }
  reset(lbs = 0) { if (!this.cap) return; const v = clamp(+lbs || 0, 0, this.totalCap); this.setSide(0, Math.min(v, this.cap[0])); this.setSide(1, v - this.side(0)); this.used = 0; }
  setSide(i, lbs) { this.wing[i] = clamp(+lbs || 0, 0, this.cap ? this.cap[i] : 1e9); this.tip[i] = 0; }
  available(i, crossfeed) { return this.wing[this.source(i, crossfeed)] > this.dead[this.source(i, crossfeed)] + 0.05; }
}

export class EA300Systems extends TutorSystems {
  constructor(fm, world) {
    super(fm, world);
    this.fuel = new AcroFuel(fm.spec.fuelTanks);
    this.fuel.source = () => (this.state?.fuel.selector === 'WING' ? 1 : 0);
    const g = fm.spec.engines[0].piston.gov, p = () => clamp(this.state.engine.prop ?? 1, 0, 1);
    this.main.govRpm = () => (p() > 0.5 ? g[1] + (g[2] - g[1]) * (p() - 0.5) * 2 : g[0] + (g[1] - g[0]) * p() * 2);
    this.extra = true;
    this.reset('cold');
  }

  _applyPending(atReset = false) {
    const st = this.state, hot = this._pending && this._pending.mode !== 'cold', air = this._pending?.mode === 'air';
    super._applyPending(atReset);
    if (!atReset || !this.extra) return;
    st.fuel.selector = hot ? 'ACRO' : 'OFF'; st.fuel.cock = true; st.engine.prop = air ? 0.5 : 1; st.strobeSel = 0;
    Object.assign(st.lights, { strobe: hot, beacon: false, nav: hot, landing: false, taxi: false });
    st.smoke = { arm: false, on: false, oil: 1 }; this.auto = this._ln = null; this.flown = {}; this._syncSel();
  }

  _syncSel() { const st = this.state; if (!this.extra) return super._syncSel(); st.engine1.fuel = st.engine2.fuel = st.fuel.selector !== 'OFF'; st.fuel.crossfeed = false; }

  set(path, value) {
    const st = this.state;
    if (path.startsWith('engine2.')) path = path.replace('engine2', 'engine1');
    if (path === 'fuel.selector') { const v = String(value).toUpperCase(), i = { LEFT: 'ACRO', BOTH: 'ACRO', RIGHT: 'WING' }[v] || v; if (SEL.includes(i)) { st.fuel.selector = i; this._syncSel(); } return; }
    if (path === 'engine1.fuel' || path === 'fuel.cock') return this.set('fuel.selector', value ? (st.fuel.selector === 'WING' ? 'WING' : 'ACRO') : 'OFF');
    if (path === 'lights.strobe') { st.lights.strobe = !!value; return; }
    if (path === 'lights.beacon' || path === 'lights.landing' || path === 'lights.taxi' || path === 'pitotHeat') { this.missing = path; return; } // not fitted
    if (path === 'smoke.arm') { st.smoke.arm = !!value; if (!value) st.smoke.on = false; return; }
    if (path === 'smoke.on') { st.smoke.on = !!value && st.smoke.arm; return; }
    super.set(path, value);
  }
  toggle(path) {
    const st = this.state;
    if (path === 'fuel.selector' || path === 'engine1.fuel' || path === 'fuel.cock') return this.set('fuel.selector', st.fuel.selector === 'OFF' ? 'ACRO' : 'OFF');
    if (path === 'lights.strobe') return this.set(path, !st.lights.strobe);
    if (/^lights\.(beacon|landing|taxi)$|^pitotHeat$/.test(path)) return this.set(path, true);
    if (path === 'smoke.arm') return this.set(path, !st.smoke.arm);
    if (path === 'smoke.on') return this.set(path, !st.smoke.on);
    return super.toggle(path);
  }
  // no separate starter button: the key itself cranks
  press(b) { if (/^engine[12]?\.start$/.test(b)) { if (this.cb('startCtrl')) { this.set('engine.magnetos', 4); this._startHold = 3; } return; } return super.press(b); }

  update(dt, env = {}) {
    const st = this.state;
    if (dt > 0) {
      this._auto(dt, env); this._line(dt); this._ground(dt); this._pull();
      const sm = st.smoke; if (sm?.on) { if (!this.powered || !this.cb('smoke') || !this.main.lit || sm.oil <= 0) sm.on = false; else sm.oil = Math.max(0, sm.oil - dt / 600); } // ten minutes of smoke oil
    }
    const keep = []; for (const [o, k, n] of [[st.lights, 'nav', 'navStrobe'], [st.lights, 'strobe', 'navStrobe'], [st.electrical, 'avionics', 'avionics'], [st.electrical, 'gen1', 'alternator'], [st.electrical, 'gen1', 'altField'], [st.electrical, 'battery', 'main']]) if (o[k] && !this.cb(n)) { keep.push([o, k]); o[k] = false; }
    // TutorSystems derives the strobe from its three-way switch: this aircraft has a plain one
    const strobe = st.lights.strobe; st.strobeSel = strobe ? 1 : 0;
    super.update(dt, env);
    st.lights.strobe = strobe; st.lights.beacon = false; for (const [o, k] of keep) o[k] = true;
  }

  // Autorotation. The panel model stalls and drops a wing by itself, but too weakly for this aircraft. Stick held aft (or
  // forward: inverted) with rudder in and the wing stalled: slow entry -> the spin settles about the flight path at spin.rate
  // and spin.alpha; fast entry (above about 70 kt) -> snap roll about the flight path at spin.snap while the controls are held.
  // Rudder neutral or stick released stops it within half a turn (handbook 4.6).
  _auto(dt, env) {
    const fm = this.fm, sp = fm.spec.spin; if (!sp) return;
    const [x, y, z, w] = fm.q, wd = env.wind || [0, 0, 0], v = [0, 1, 2].map((i) => fm.vel[i] - (wd[i] || 0)), V = Math.hypot(...v) || 1, eas = V * Math.exp(-fm.pos[1] / 18600);
    const tx = 2 * (z * v[1] - y * v[2]), ty = 2 * (x * v[2] - z * v[0]), tz = 2 * (y * v[0] - x * v[1]); // world -> body
    const b = [v[0] + w * tx + z * ty - y * tz, v[1] + w * ty + x * tz - z * tx, v[2] + w * tz + y * tx - x * ty].map((q) => q / V), a = Math.atan2(-b[1], -b[2]), inv = a < 0 ? -1 : 1;
    this._al = a; this._be = Math.asin(clamp(b[0], -1, 1));
    const wings = fm.surfaces.filter((s) => s.side && !s.detached), st = wings.reduce((q, s) => q + s.stalled, 0) / Math.max(1, wings.length);
    const stick = clamp((fm.surf.elevator || 0) * inv, -1, 1), rud = fm.surf.rudder || 0, s = this.auto || (this.auto = { k: 0, dir: 0, snap: 0, t: 0, turns: 0 });
    const near = Math.abs(a) > 0.19, off = fm.onGround || fm.crashed || wings.length < 4 || this._ln?.s > 1 || eas > 92 || Math.abs(b[2]) < 0.2 && eas > 45;
    if (!off && s.k < 0.05 && stick > 0.55 && Math.abs(rud) > 0.5 && (st > 0.12 || (near && eas > 36))) { s.dir = Math.sign(rud); s.snap = eas > 36 ? 1 : 0; s.t = 0; s.turns = 0; }
    const held = !off && s.dir && stick > 0.3 && rud * s.dir > 0.25, against = Math.max(0, -rud * s.dir);
    s.snap = clamp(s.snap - (s.snap && eas < 31 ? dt / 0.6 : 0), 0, 1); // the snap roll decays into a spin once the speed is gone
    s.k = clamp(s.k + (held ? (s.snap > 0.5 ? 1 / 0.2 : 1 / 0.9) : off ? -5 : -(1.5 + 1.2 * against + 1.6 * s.snap)) * dt, 0, 1);
    if (s.k <= 0) { if (this._ext) { fm.extMoment = fm.ext = null; this._ext = false; } return; }
    this._ext = true;
    const I = fm._inertia || fm.spec.inertia, k = s.k * s.k * (3 - 2 * s.k), rate = sp.rate * (1 - s.snap) + sp.snap * clamp(eas / 56, 0.75, 1.15) * s.snap;
    const W = held ? rate * s.dir * inv : 0, ail = clamp((fm.surf.aileron || 0) * s.dir * inv, -1, 1); // in-spin aileron speeds the rotation up, out-spin aileron flattens the spin
    const dn = [-2 * (x * y + w * z), -(1 - 2 * (x * x + z * z)), -2 * (y * z - w * x)], g = 0.6 * (1 - s.snap), ax = b.map((q, i) => (1 - g) * q + g * dn[i]), al = Math.hypot(...ax) || 1;
    const wt = ax.map((q) => (q / al) * W * (1 + 0.2 * ail)), want = ((sp.alpha - 14 * s.snap - 7 * ail) * Math.PI) / 180;
    if (held) { wt[0] += clamp((want - Math.abs(a)) * inv * 3.2, -1.6, 1.6); wt[1] += clamp(-b[0] * 2.5, -1, 1) * (1 - s.snap); } // nose held at the spin's own angle, no large sideslip
    const G = held ? (s.snap > 0.5 ? 9 : 11) : 5 + 14 * s.snap; if (held && s.snap < 0.5 && s.k > 0.5) this.flown.spin = true; // for the checklist
    fm.extMoment = [0, 1, 2].map((i) => I[i] * clamp((wt[i] - fm.w[i]) * G * (held || i ? 1 : 0.35), -34, 34) * k);
    s.t += dt; s.turns += (Math.hypot(...fm.w) * dt) / 6.2832;
    const over = s.snap > 0.5 ? 0 : (eas * eas) / (sp.ias * sp.ias) - 1; // both wings stalled deep: the descent settles at spin.ias
    fm.ext = over > 0 && held ? [{ f: v.map((q) => (-q / V) * (fm.spec.mass + (fm.massDelta || 0)) * 9.81 * Math.min(1.4, over) * k), p: [0, 0, 0] }] : null;
  }

  // The vertical line and the hammerhead. A pilot keeps the line with small pressures on the stick and holds the aircraft in its plane over the
  // top with opposite aileron and forward stick; a key can do neither. So: stick free within 20 degrees of straight up -> the nose goes to the
  // vertical and stays there while there is speed (the roll key still works: vertical rolls). Rudder held there below 65 kt -> the turn stays in
  // its plane and stops nose down; that line is kept for 3 s or until the stick is pulled, and the pull-out stays in the plane too. Any other key
  // ends the help at once.
  _line(dt) {
    const fm = this.fm, c = fm.controls, K = ['pitch', 'roll', 'yaw'], l = this._ln || (this._ln = { s: 0, t: 0, k: 0, d: 0, mute: 0, ip: 0, iy: 0, u: null, side: null, in: [0, 0, 0], out: [NaN, NaN, NaN] }); if (!l.s && !l.mute && fm.forward[1] < 0.79) return;
    K.forEach((q, i) => { if (c[q] !== l.out[i]) l.in[i] = c[q]; }); // what the page wrote (once per picture), not our own value
    const [P, R, Y] = l.in, [x, y, z, w] = fm.q, f = fm.forward, W = fm.w, V = Math.hypot(...fm.vel), kt = V * Math.exp(-fm.pos[1] / 18600) * 1.944;
    const body = ([a, b, d]) => { const tx = 2 * (z * b - y * d), ty = 2 * (x * d - z * a), tz = 2 * (y * a - x * b); return [a + w * tx + z * ty - y * tz, b + w * ty + x * tz - z * tx, d + w * tz + y * tx - x * ty]; };
    const flat = () => { const u = fm.up, n = Math.hypot(u[0], u[2]) || 1; return [u[0] / n, 0, u[2] / n]; }, go = (s) => { l.t = 0; if (!l.s) { l.k = l.ip = l.iy = 0; l.u = null; } l.s = s; }, bad = fm.onGround || fm.crashed || (this.auto?.k || 0) > 0.05;
    if (l.mute && (Math.abs(Y) < 0.2 || (l.mute -= dt) <= 0)) l.mute = 0;
    if (l.s < 2 && !bad && !l.mute && f[1] > 0.8 && kt < 65 && Math.abs(Y) > 0.5 && Math.abs(P) < 0.3 && Math.abs(R) < 0.3) { l.d = Math.sign(Y); const u = l.s ? l.u : null; go(2); l.u = u || flat(); l.side = [l.u[2] * l.d, 0, -l.u[0] * l.d]; }
    else if (l.s === 0) { if (!bad && f[1] > 0.94 && Math.abs(P) < 0.06 && kt > 14) go(1); }
    else if (l.s === 1 && (bad || f[1] < 0.88 || Math.abs(P) > 0.06 || kt < 8)) go(0);
    else if (l.s === 2 && (bad || Math.abs(P) > 0.3 || Math.abs(R) > 0.3 || l.t > 8)) go(0);
    else if (l.s === 3 && (bad || Math.abs(R) > 0.06 || (Math.abs(P) > 0.06 ? f[1] > -0.35 || l.t > 9 : l.t > 3 || kt > 130))) { if (Math.abs(Y) > 0.2) l.mute = 1.5; go(0); }
    l.t += dt; if (!l.s) { l.out = [NaN, NaN, l.mute ? (c.yaw = 0) : NaN]; return; }
    const lim = (v) => clamp(v, -1, 1), g = clamp((31 / Math.max(V, 1)) ** 2, 0.08, 1.3) * 1.2, line = (e0, e1) => { l.ip = clamp(l.ip + e0 * 0.8 * dt, -0.5, 0.5); l.iy = clamp(l.iy + e1 * 0.8 * dt, -0.5, 0.5); return [(clamp(3 * e0, -0.7, 0.7) - W[0]) * g + l.ip, (W[1] - clamp(2.5 * e1, -0.6, 0.6)) * g - l.iy]; };
    let o;
    if (l.s === 1) { // l.u: where the canopy points, kept from the moment the roll key is free
      const u = body([0, 1, 0]), [a, b] = line(u[1], -u[0]), roll = Math.abs(R) > 0.03; l.k = clamp(l.k + (l.t > 0.15 ? dt / 0.35 : 0), 0, 1); if (roll || !l.u || Math.abs(W[2]) > 0.5) l.u = flat();
      o = [a * l.k, roll ? R : (W[2] + 1.6 * body(l.u)[0]) * g * l.k, Math.abs(Y) > 0.06 ? Y : b * l.k];
    }
    else if (l.s === 2) { // u: where the canopy should point; th: what is left of the turn (the nose may start a little on the wrong side)
      const u = body(l.u), a = Math.atan2(f[0] * l.side[0] + f[2] * l.side[2], -f[1]), th = a < -1.6 ? a + 6.2832 : a, rate = -W[1] * l.d, want = th > 0.15 ? Math.sqrt(6 * th) - 0.2 : 5 * th;
      o = [(2.4 * u[2] - W[0]) * 1.3 * g, (W[2] + 2.4 * u[0]) * 1.3 * g, l.d * (clamp(want, -1.5, 9) - rate) * 2.5];
      if (th < 0.09 && Math.abs(rate) < 0.6) { l.ip = l.iy = 0; go(3); this.flown.hammer = true; } else if (Math.abs(Y) < 0.2 && th > 2.2) go(f[1] > 0.94 ? 1 : 0);
    } else { // r: where the right wing should point, so that the pull-out ends on the exact reverse heading
      const d = body([0, -1, 0]), r = body([-l.u[2], 0, l.u[0]]), pull = Math.abs(P) > 0.06;
      o = [pull ? P : line(d[1], 0)[0], (W[2] - clamp(2.4 * r[1], -1.5, 1.5)) * 1.3 * g, (W[1] + clamp(2.4 * r[2], -1, 1)) * 1.6 * g];
    }
    K.forEach((q, i) => { l.out[i] = c[q] = lim(o[i]); });
  }

  // What a pilot's feet and hand do on the ground without thinking, so that held keys do not wreck this short, light taildragger.
  // Rudder: the page works out its rudder help once per picture; at ten pictures a second that is too late for this strong rudder in the
  // propeller stream and the take-off run would weave, so between two pictures the same rule goes on here. A pedal held at speed is eased
  // off before the aircraft tips. Brakes: eased off as the tail gets light, or it would swing round or stand on its nose. Ailerons: small
  // while the wheels carry the aircraft, but the whole travel to pick up a low wing; the full roll rate is back 0.6 s after lift-off.
  _ground(dt) {
    const fm = this.fm, c = fm.controls, f = this._gr || (this._gr = { yaw: 0, yawOut: NaN, r: 0, h: 0, roll: 0, rollOut: NaN, tail: 1, hand: 1, brakes: fm.spec.gear.filter((g) => g.brake).map((g) => [g, (g.torque0 ??= g.brakeTorque)]), ail: fm.surfaces.filter((s) => s.aileron).map((s) => [s, s.aileron]) });
    const on = fm.onGround && !fm.crashed, V = Math.hypot(fm.vel[0], fm.vel[2]), r = fm.w[1] * 57.3; // deg/s, + = nose left
    const nose = (this._nose = Math.asin(clamp(fm.forward[1], -1, 1)) * 57.3 + fm.w[0] * 14), bank = -Math.asin(clamp(fm.right[1], -1, 1)) * 57.3 - fm.w[2] * 12, lean = bank * Math.sign(fm.surf.aileron || 0); // deg, a quarter of a second ahead
    f.tail += (clamp(fm.gearState[0].load / 790, 0, 1) - f.tail) * Math.min(1, dt / 0.12); f.hand = clamp(f.hand + (fm.onGround ? -5 : 1.6) * dt, 0, 1); // tail: 1 = the wheel's load at rest
    for (const [g, T] of f.brakes) g.brakeTorque = T * (on ? clamp(Math.min((nose - 5) / 4, V > 1 ? 0.25 + 1.5 * f.tail : 1), 0.25, 1) * (V < 0.6 ? 1.5 : 1) : 1); // standing discs grip better than turning ones
    const small = clamp((16 / Math.max(V, 1)) ** 2, 0.1, 1), pick = clamp((-lean - 2) / 4, 0, 1), k = f.hand + (1 - f.hand) * (small + (1 - small) * pick) * clamp((5 - lean) / 2, -1, 1);
    for (const [s, q] of f.ail) s.aileron = q * k;
    if (!on) { f.yawOut = f.rollOut = NaN; return; }
    if (c.yaw !== f.yawOut) { f.yaw = c.yaw; f.r = r; f.h = 0; } else f.h += r * dt;
    const over = Math.abs(fm.w[1]) - 2.7 / Math.max(3, V);
    c.yaw = f.yawOut = clamp(f.yaw + (r - f.r) * 0.35 + f.h * 0.25 + (over > 0 ? Math.sign(r) * Math.min(1.6, over * 6) : 0), -1, 1);
    if (c.roll !== f.rollOut) f.roll = c.roll;
    c.roll = f.rollOut = clamp(f.roll - Math.sign(bank) * clamp((Math.abs(bank) - 2) * 0.09, 0, 1) * clamp(1 - 2 * Math.abs(f.roll), 0, 1), -1, 1);
  }

  // Full aft stick. Above the manoeuvring speed the arm gives way before the wing does (spec.pull), so a held key stays near 11 g. Round a
  // loop or a tight turn a held key stops at the edge of the stall (buffet) instead of going through it. With rudder in (snap roll, spin)
  // and in slow level flight (plain stall, three-point landing) the whole travel is there.
  _pull() {
    const fm = this.fm, p = fm.spec.pull, e = this._elev || (this._elev = fm.surfaces.filter((s) => s.elevator).map((s) => [s, s.elevator])), V = Math.hypot(...fm.vel), v = V * Math.exp(-fm.pos[1] / 18600) * 1.944, [x, , z] = fm.q;
    const ss = (lo, hi, q) => { const t = clamp((q - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); }, a = (this._al || 0) * 57.3 * Math.sign(fm.surf.elevator);
    const on = (1 - ss(0.3, 0.6, Math.abs(fm.surf.rudder || 0))) * (1 - (this.auto?.k || 0)) * Math.max(1 - ss(0.6, 0.85, 1 - 2 * (x * x + z * z)), ss(0.6, 1.3, (V * Math.abs(fm.w[0])) / 9.81)) * (fm.onGround ? 0 : 1);
    const push = fm.onGround && fm.surf.elevator < 0 ? clamp(((this._nose ?? 9) + 2) / 3, 0, 1) : 1; // tail up on the take-off run, but never the propeller into the ground
    if (p) for (const [s, k] of e) s.elevator = k * push * Math.min(1, (p.ias / Math.max(v, 1)) ** p.exp) * (1 - on * (1 - clamp((p.alpha + 2 - a) / 4, 0.1, 1)));
  }

  readouts(env = {}) {
    const r = super.readouts(env), F = this.fuel, L = (i) => (F.side(i) * LB_KG) / 0.72, P = this.powered, st = this.state, a = r.annunciators;
    Object.assign(r, { fuelAcroL: L(0), fuelWingL: L(1), propLever: st.engine.prop, spinning: this.auto?.k > 0.5 ? this.auto.dir : 0, flown: this.flown, smoke: st.smoke, amps: P ? r.amps ?? 0 : 0, missing: this.missing || null });
    a.fuelImbalance = false; a.lowFuelL = P && L(0) < LOW_ACRO + 5.5 && st.fuel.selector !== 'WING'; a.lowFuelR = P && st.fuel.selector === 'WING' && L(1) < 8;
    a.masterCaution = !!(a.gen1 || a.lowFuelL || a.lowFuelR || a.lowVolts); this.missing = null;
    return r;
  }
}
