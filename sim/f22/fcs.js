// Digital fly-by-wire flight control system (FLCS), run every physics step (240 Hz) on top of the per-surface
// airframe in flight/fdm.js + flight/f22.js (limits from spec.fcs, thrust vectoring from spec.tvc). The pilot's stick is a command, not a surface position:
//  - pitch, up and away: g command (neutral = hold the flight path, i.e. cos(pitch) / cos(bank) g; full aft = +9 g,
//    full forward = -3 g) with a pitch-rate damper and an integrator (auto trim). AoA limiter: spec.fcs.alphaMax (-5),
//    the g command is cut so the jet cannot be pulled past it.
//  - pitch, gear down (takeoff / landing gains): pitch-rate command with attitude hold, same AoA limiter.
//  - pitch, weight on wheels: stick straight to the stabilators (rotation), integrators reset.
//  - roll: roll-rate command, max spec.fcs.pMax deg/s clean (gear down: half), faded at high AoA; bank hold when the stick
//    is centred. Differential stabilators + flaperons (both are in the airframe spec as roll surfaces).
//  - yaw: rudder pedals + yaw damper + sideslip feedback (coordinated turns) + aileron-rudder interconnect.
//  - trailing-edge flaps droop with the gear handle.
//  - thrust vectoring (fcs.tvc, rad, + = nose up): follows the pitch command, full authority at low dynamic pressure.
// fm body rates: w[0] > 0 pitch up, w[1] > 0 yaw left, w[2] > 0 roll left.
const DEG = Math.PI / 180, G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

function qrot(q, v) {
  const [qx, qy, qz, qw] = q, [x, y, z] = v;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
}
const conj = (q) => [-q[0], -q[1], -q[2], q[3]];

export class FCS {
  constructor(fm) {
    this.fm = fm;
    const L = fm.spec.fcs || {};
    this.alphaMax = L.alphaMax ?? 25;
    this.gMax = L.gMax ?? 9;
    this.gMin = L.gMin ?? -3;
    this.pMax = L.pMax ?? 300;
    this.liftSlope = L.lift ?? 4.2;
    this.kp = L.gainPitch ?? 1; this.kr = L.gainRoll ?? 1; this.ky = L.gainYaw ?? 1;
    this.reset();
  }

  reset() {
    this.iPitch = 0;
    this.iRoll = 0;
    this.bankHold = null;
    this.pitchHold = null;
    this.mode = 'ground';
    this.nzCmd = 1;
    this.nzF = 1; // filtered normal load (accelerometer)
    this.limiting = false; // AoA / g limiter active (HUD cue)
    this.launchT = 0; // s of post-catapult rotation assist left
    this.alpha = 0; this.beta = 0; this.qbar = 0;
    this.tvc = 0;
    this.on = true;
    this.out = { pitch: 0, roll: 0, yaw: 0 };
  }

  // pilot: { pitch (+ = pull), roll (+ = right), yaw (+ = right), trim (-1..1, nose up +) }, gearDown: handle position
  update(dt, pilot, env, gearDown) {
    const fm = this.fm, c = fm.controls;
    const air = qrot(conj(fm.q), [fm.vel[0] - (env.wind?.[0] || 0), fm.vel[1] - (env.wind?.[1] || 0), fm.vel[2] - (env.wind?.[2] || 0)]);
    const V = Math.max(1, Math.hypot(air[0], air[1], air[2]));
    const rho = window.FS.airDensity(fm.pos[1]);
    const qbar = 0.5 * rho * V * V;
    const alpha = Math.atan2(-air[1], Math.max(-air[2], 0.1));
    const beta = Math.asin(clamp(air[0] / V, -1, 1));
    const f = qrot(fm.q, [0, 0, -1]), r = qrot(fm.q, [1, 0, 0]), u = qrot(fm.q, [0, 1, 0]);
    const pitch = Math.asin(clamp(f[1], -1, 1)), bank = Math.atan2(-r[1], u[1]);
    const q = fm.w[0], p = -fm.w[2], yr = -fm.w[1];
    this.nzF += ((fm.accelBody[1] / G) - this.nzF) * Math.min(1, dt * 40);
    const nz = this.nzF;
    // gain schedule: surface power ~ qbar (reference 18 kPa ~ 330 KCAS at sea level)
    const ks = clamp(18000 / Math.max(qbar, 1500), 0.22, 6);
    const kP = ks * this.kp, kR = ks * this.kr, kY = Math.min(ks, 2.5) * this.ky; // per-aircraft gain scaling (spec.fcs)
    const wow = fm.wow || fm.onGround;
    const out = this.out;
    this.limiting = false;

    // ---------------- pitch ----------------
    const sp = clamp(pilot.pitch, -1, 1);
    const aMax = this.alphaMax * DEG, aMin = -5 * DEG;
    if (wow || V < 35) {
      this.mode = 'ground';
      out.pitch = clamp(sp * 1.0 - q * 0.6, -1, 1);
      this.iPitch = 0;
      this.pitchHold = null;
      this.nzCmd = 1;
    } else if (gearDown) {
      // takeoff / landing gains: pitch-rate command, attitude hold when the stick is centred
      this.mode = 'tol';
      let qCmd;
      if (Math.abs(sp) > 0.04) {
        qCmd = sp * 16 * DEG + pilot.trim * 2 * DEG;
        this.pitchHold = null;
      } else {
        if (this.pitchHold === null) this.pitchHold = pitch;
        this.pitchHold += pilot.trim * 2 * DEG * dt;
        // after a catapult shot (hands off) the FLCS rotates to the fly-away attitude
        if (this.launchT > 0) this.pitchHold += clamp(11 * DEG - this.pitchHold, -12 * DEG * dt, 12 * DEG * dt);
        qCmd = clamp((this.pitchHold - pitch) * 1.2, -8 * DEG, 8 * DEG) * Math.cos(bank);
      }
      if (this.launchT > 0) this.launchT -= dt;
      // AoA limiter (+ g)
      const aLim = (aMax - alpha) * 1.6, aLo = (aMin - alpha) * 1.6;
      if (qCmd > aLim) { qCmd = aLim; this.limiting = true; }
      if (qCmd < aLo) qCmd = aLo;
      const e = qCmd - q;
      this.iPitch = clamp(this.iPitch + e * 2.2 * kP * dt, -1, 1);
      out.pitch = clamp(e * 2.4 * kP + this.iPitch, -1, 1);
      this.nzCmd = nz;
    } else {
      this.mode = 'cruise';
      this.pitchHold = null;
      // neutral stick = flight-path hold: level-turn g (1 / cos bank, max 2 g at 60 deg), fading to 0 g at 90 deg bank,
      // inverted the gravity component along the body normal (cos bank < 0: pushes to hold the path)
      const ab = Math.abs(bank);
      const bankF = ab <= 60 * DEG ? 1 / Math.cos(bank) : ab <= 90 * DEG ? (2 * (90 * DEG - ab)) / (30 * DEG) : Math.cos(bank);
      let nzCmd = Math.cos(pitch) * bankF + (sp >= 0 ? sp * (this.gMax - 1) : sp * (1 - this.gMin)) + pilot.trim * 0.5;
      nzCmd = clamp(nzCmd, this.gMin, this.gMax);
      // AoA limiter: the g you can command shrinks to what the remaining AoA margin allows
      const nzPerRad = Math.max(2, (qbar * fm.spec.ref.area * this.liftSlope) / ((fm.spec.mass + (fm.massDelta || 0)) * G)); // ~ g per rad of AoA
      const nzA = nz + (aMax - alpha) * nzPerRad * 0.9;
      if (nzCmd > nzA) { nzCmd = nzA; this.limiting = true; }
      const nzLo = nz + (aMin - alpha) * nzPerRad * 0.9;
      if (nzCmd < nzLo) nzCmd = nzLo;
      if (nzCmd >= this.gMax - 0.05) this.limiting = true;
      this.nzCmd = nzCmd;
      const e = nzCmd - nz;
      // g error -> pitch-rate demand; the inner loop flies the rate
      const qCmd = clamp(e * (G / V) * 2.6, -60 * DEG, 60 * DEG) + (nzCmd - 1) * (G / V) * 0.6;
      const eq = qCmd - q;
      this.iPitch = clamp(this.iPitch + (e * 0.09 + eq * 0.6) * kP * dt, -1, 1);
      out.pitch = clamp(eq * 2.0 * kP + e * 0.05 * kP + this.iPitch, -1, 1);
    }

    // ---------------- roll ----------------
    const sr = clamp(pilot.roll, -1, 1);
    if (wow || V < 35) {
      out.roll = sr * 0.3;
      this.iRoll = 0;
      this.bankHold = null;
    } else {
      const pMax = this.pMax * DEG * (gearDown ? 0.5 : 1) * (1 - 0.75 * smooth(this.alphaMax * 0.6 * DEG, this.alphaMax * 1.15 * DEG, alpha)) * (0.35 + 0.65 * smooth(1500, 9000, qbar));
      let pCmd;
      if (Math.abs(sr) > 0.03) {
        pCmd = sr * Math.abs(sr) ** 0.4 * pMax; // a little softer around the centre
        this.bankHold = null;
      } else {
        if (this.bankHold === null && Math.abs(p) < 12 * DEG) this.bankHold = bank;
        pCmd = 0;
        if (this.bankHold !== null && Math.abs(bank) < 80 * DEG) {
          const be = ((this.bankHold - bank + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          pCmd = clamp(be * 1.5, -20 * DEG, 20 * DEG);
        }
      }
      const e = pCmd - p;
      this.iRoll = clamp(this.iRoll + e * 0.6 * kR * dt, -0.3, 0.3);
      out.roll = clamp(e * 0.55 * kR + this.iRoll, -1, 1);
    }

    // ---------------- yaw ----------------
    const sy = clamp(pilot.yaw, -1, 1);
    if (wow || V < 35) {
      out.yaw = sy;
      // jets with a side-force limit on the ground (spec.steer.g): with speed the pedals ask for a yaw rate instead of a
      // rudder angle, with a damper, so that a full pedal at 100 kt swings the nose but does not roll the jet over its gear
      const gl = fm.spec.steer?.g;
      if (gl && V > 15) {
        const k = smooth(15, 35, V), e = (sy * gl * G) / V - yr;
        out.yaw = sy * (1 - k) + k * clamp(e * (fm.spec.steer.kr ?? 6), -1, 1);
      }
    } else {
      const rCoord = (G * Math.sin(bank) * Math.cos(pitch)) / V; // coordinated turn yaw rate (body ~)
      const ari = out.roll * 0.12 * smooth(5 * DEG, 20 * DEG, alpha);
      out.yaw = clamp(sy * (gearDown ? 1 : 0.6) + (beta * 3.5 - (yr - rCoord) * 1.6) * kY + ari, -1, 1);
    }

    // thrust vectoring: nozzles follow the pitch command; full authority below ~8 kPa (slow / high AoA), 35 % fast
    const tv = this.fm.spec.tvc;
    const tvTarget = tv && !wow ? out.pitch * tv.deg * DEG * (0.35 + 0.65 * (1 - smooth(4000, 16000, qbar))) : 0;
    this.tvc += clamp(tvTarget - this.tvc, -1.2 * dt, 1.2 * dt);
    c.pitch = out.pitch;
    c.roll = out.roll;
    c.yaw = out.yaw;
    c.trim = 0;
    c.flaps = gearDown || (!wow && V < 110 && alpha > 8 * DEG) ? 1 : 0;
    this.alpha = alpha / DEG;
    this.beta = beta / DEG;
    this.qbar = qbar;
  }
}
