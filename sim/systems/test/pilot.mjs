// Simple scripted "test pilot" controllers flying the FlightModel from true attitude data.
import { DEG, KT } from './harness.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

export class Pilot {
  constructor(fm, env) {
    this.fm = fm;
    this.env = env;
    this.iPitch = 0;
    this.iSpeed = 0;
    this.thetaT = 0;
  }
  ins() {
    return this.fm.instruments(this.env);
  }
  // Hold a pitch attitude (deg) with elevator; trim left alone.
  pitchHold(theta, dt) {
    const i = this.ins();
    const e = theta - i.pitch;
    this.iPitch = clamp(this.iPitch + e * 0.01 * dt, -0.5, 0.5);
    this.fm.controls.pitch = clamp(0.06 * e - 0.04 * (this.fm.w[0] / DEG) + this.iPitch, -1, 1);
  }
  // Wings level / bank hold with ailerons, coordinated-ish rudder for heading on the ground.
  bankHold(phi, dt) {
    const i = this.ins();
    this.fm.controls.roll = clamp(0.04 * (phi - i.bank) - 0.02 * (-this.fm.w[2] / DEG), -1, 1);
  }
  headingHold(hdg, dt) {
    const i = this.ins();
    const e = wrap180(hdg - i.heading);
    if (this.fm.onGround) {
      this.fm.controls.yaw = clamp(0.15 * e + 0.25 * (this.fm.w[1] / DEG), -1, 1);
      this.bankHold(0, dt);
    } else {
      this.bankHold(clamp(e * 1.5, -25, 25), dt);
      // ball centring: rudder against the lateral specific force
      this.fm.controls.yaw = clamp(-this.fm.accelBody[0] * 0.08 + 0.4 * this.fm.w[1], -1, 1);
    }
  }
  // Hold an airspeed (kt) with pitch.
  speedHold(kt, dt) {
    const i = this.ins();
    const e = i.ias - kt;
    this.iSpeed = clamp(this.iSpeed + e * 0.05 * dt, -6, 10);
    this.pitchHold(clamp(2 + 0.6 * e + this.iSpeed, -10, 18), dt);
  }
  // Hold an altitude (m) with pitch.
  altHold(h, dt) {
    const vsT = clamp((h - this.fm.pos[1]) * 0.15, -3, 3);
    const e = vsT - this.fm.vel[1];
    this.thetaT = clamp(this.thetaT + e * 0.4 * dt, -8, 12);
    this.pitchHold(this.thetaT + e * 0.8, dt);
  }
}
export { clamp, wrap180, KT };
