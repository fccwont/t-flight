// Bendix/King KAP 140 two-axis autopilot with altitude preselect.
// Lateral: ROL (wings level), HDG (heading bug on the DG), NAV (VOR/LOC tracking with intercept),
// APR (approach: LOC + glideslope arm), REV (localizer back course). Vertical: VS, ALT, GS. ALT ARM captures
// the preselected altitude. The servos drive fm.controls.pitch / roll smoothly, and an auto-trim servo moves
// fm.controls.trim to offload the pitch servo (like the real electric trim).
import { DEG, clamp, approach, wrap180, lag } from './util.js';

const G = 9.81;
const VS_LIMIT = 1500;
const BANK_LIMIT = 20;

export class KAP140 {
  constructor() {
    this.reset();
  }

  reset() {
    this.on = false;
    this.lateral = 'ROL';
    this.vertical = 'VS';
    this.armLat = null; // 'NAV' | 'APR' | 'REV'
    this.armAlt = false;
    this.armGs = false;
    this.gsWanted = false;
    this.altHold = 0;
    this.thetaBase = 0;
    this.ail = 0;
    this.rollI = 0;
    this.elev = 0;
    this.xtkPrev = null;
    this.xtkRate = 0;
    this.showVsTimer = 0;
    this.baroTimer = 0;
    this.discTimer = 0; // "AP" flashes after a disconnect
    this.trimFail = false;
    this.overrideT = 0;
    if (this.overrideDisconnect === undefined) this.overrideDisconnect = false; // set true to enable
    this.lastCtx = null;
  }

  // --- Buttons -------------------------------------------------------------
  press(btn, ctx, st) {
    const ap = st.ap;
    if (!ctx.powered) return;
    const engageIfOff = () => {
      if (!this.on) this.engage(ctx, st);
    };
    switch (btn) {
      case 'AP':
        if (this.on) this.disengage(ctx.fm);
        else this.engage(ctx, st);
        break;
      case 'HDG':
        if (!this.on) {
          this.engage(ctx, st);
          this.lateral = 'HDG';
        } else this.lateral = this.lateral === 'HDG' ? 'ROL' : 'HDG';
        if (this.lateral === 'HDG' && (this.armLat === null)) this.xtkPrev = null;
        break;
      case 'NAV':
      case 'APR':
      case 'REV': {
        engageIfOff();
        const active = this.lateral === btn || this.armLat === btn;
        if (active) {
          // Cancel: back to wings level (keep HDG if it was the intercept mode)
          if (this.lateral === btn) this.lateral = 'ROL';
          this.armLat = null;
          if (btn === 'APR') {
            this.armGs = false;
            this.gsWanted = false;
            if (this.vertical === 'GS') this.vertical = 'VS';
          }
        } else {
          if (this.lateral === 'NAV' || this.lateral === 'APR' || this.lateral === 'REV') this.lateral = 'ROL';
          this.armLat = btn;
          this.armGs = btn === 'APR' && ctx.nav1.isLoc;
          this.gsWanted = btn === 'APR';
          if (this.vertical === 'GS' && btn !== 'APR') this.vertical = 'VS';
          this.xtkPrev = null;
        }
        break;
      }
      case 'ALT':
        if (!this.on) return;
        if (this.vertical === 'ALT') {
          this.vertical = 'VS';
          ap.vsTarget = 0;
          this.showVsTimer = 3;
        } else {
          this.vertical = 'ALT';
          this.altHold = ctx.alt;
          this.armAlt = false;
        }
        break;
      case 'UP':
      case 'DN': {
        if (!this.on) return;
        const s = btn === 'UP' ? 1 : -1;
        if (this.vertical === 'ALT') this.altHold += 20 * s;
        else if (this.vertical === 'VS') {
          ap.vsTarget = clamp(ap.vsTarget + 100 * s, -VS_LIMIT, VS_LIMIT);
          this.showVsTimer = 3;
        }
        break;
      }
      case 'ARM':
        this.armAlt = !this.armAlt;
        break;
      case 'BARO':
        this.baroTimer = 3;
        break;
    }
  }

  engage(ctx, st) {
    if (!ctx.powered || !ctx.tcOk) return;
    this.on = true;
    this.lateral = 'ROL';
    this.vertical = 'VS';
    this.armLat = null;
    this.armGs = false;
    st.ap.vsTarget = clamp(Math.round(ctx.vs / 100) * 100, -VS_LIMIT, VS_LIMIT);
    this.showVsTimer = 3;
    this.armAlt = Math.abs(st.ap.altTarget - ctx.alt) > 60;
    this.thetaBase = ctx.pitch;
    this.elev = 0;
    this.ail = ctx.fm ? ctx.fm.controls.roll : 0;
    this.rollI = 0;
    this.xtkPrev = null;
  }

  disengage(fm, flash = true) {
    if (!this.on) return;
    this.on = false;
    this.armLat = null;
    this.armGs = false;
    if (flash) this.discTimer = 5;
    if (fm) {
      fm.controls.pitch = 0;
      fm.controls.roll = 0;
    }
  }

  // Altitude preselect changed: arms capture (like the real unit).
  altSelected(st, ctx) {
    if (this.on && this.vertical !== 'ALT') this.armAlt = true;
    else if (this.on && Math.abs(st.ap.altTarget - ctx.alt) > 60) this.armAlt = true;
  }

  // --- Control laws ----------------------------------------------------------
  // ctx: { powered, tcOk, fm, alt (ft indicated), vs (fpm), pitch, bank (deg), pitchRate, rollRate (deg/s, + up / right),
  //        heading (DG deg), tas (m/s), gs (m/s ground speed), nav1 }
  update(dt, ctx, st) {
    this.lastCtx = ctx;
    this.showVsTimer = Math.max(0, this.showVsTimer - dt);
    this.baroTimer = Math.max(0, this.baroTimer - dt);
    this.discTimer = Math.max(0, this.discTimer - dt);
    if (!this.on) return;
    const fm = ctx.fm;
    if (!ctx.powered || !ctx.tcOk || fm.crashed) return this.disengage(fm);
    const ap = st.ap;
    const nav = ctx.nav1;
    const V = Math.max(20, ctx.tas);
    // Optional: pilot overpowering the servos disconnects (only if enabled). Pilot input = whatever the caller
    // wrote into fm.controls since our last output.
    if (this.overrideDisconnect) {
      const pp = Math.abs(fm.controls.pitch - this.elev) < 1e-9 ? 0 : fm.controls.pitch;
      const pr = Math.abs(fm.controls.roll - this.ail) < 1e-9 ? 0 : fm.controls.roll;
      this.overrideT = Math.abs(pp) > 0.6 || Math.abs(pr) > 0.6 ? (this.overrideT || 0) + dt : 0;
      if (this.overrideT > 0.5) return this.disengage(fm);
    }

    // ---- Lateral ----
    let bankCmd = 0;
    const lim = BANK_LIMIT;
    const hdgBank = (hdg) => clamp(wrap180(hdg - ctx.heading) * 1.0, -lim, lim);

    // Arming / capture of NAV / APR / REV
    const navModeFor = (m) => ({ fs: nav.isLoc ? 2.5 : 10, rev: m === 'REV', tau: nav.isLoc || m === 'APR' ? 22 : 40 });
    let track = null; // { desired (deg), xtk (m, + = aircraft right of the desired track) }
    const mode = this.lateral === 'NAV' || this.lateral === 'APR' || this.lateral === 'REV' ? this.lateral : this.armLat;
    if (mode && nav.valid && nav.distance != null) {
      const p = navModeFor(mode);
      let desired = nav.isLoc ? nav.course : st.nav1.obs;
      if (p.rev) desired += 180;
      let dev = nav.cdiRaw * p.fs; // deg, needle sense (+ right)
      dev = clamp(dev, -60, 60);
      const xtk = (p.rev ? 1 : -1) * Math.max(nav.distance, 200) * Math.sin(dev * DEG);
      track = { desired, xtk, tau: p.tau };
      const rate = this.xtkPrev === null ? 0 : (xtk - this.xtkPrev) / Math.max(dt, 1e-3);
      this.xtkRate = this.xtkPrev === null ? 0 : lag(this.xtkRate, clamp(rate, -80, 80), 1.0, dt);
      this.xtkPrev = xtk;
    } else {
      this.xtkPrev = null;
      this.xtkRate = 0;
    }
    // Capture armed lateral mode when the needle comes alive and the aircraft is converging
    if (this.armLat && track) {
      const cdi = Math.abs(nav.cdi);
      const converging = track.xtk * this.xtkRate < 0;
      const needed = Math.abs(track.xtk) / track.tau; // closure rate wanted at this offset
      if (cdi < 0.15 || (cdi < 0.95 && converging && Math.abs(this.xtkRate) > 0.6 * Math.min(needed, V * 0.7))) {
        this.lateral = this.armLat;
        this.armLat = null;
      } else if (cdi < 0.95 && Math.abs(wrap180(ctx.heading - track.desired)) < 15) {
        this.lateral = this.armLat;
        this.armLat = null;
      }
    }
    if (this.lateral === 'HDG') bankCmd = hdgBank(ap.hdgBug);
    else if (this.lateral === 'ROL') {
      if (this.armLat && track) {
        // 45 deg intercept toward the course
        const sgn = track.xtk > 0 ? -1 : 1;
        bankCmd = hdgBank(track.desired + 45 * sgn);
      } else bankCmd = 0;
    } else if (track) {
      const maxRate = V * Math.sin(45 * DEG);
      const desiredRate = -clamp(track.xtk / track.tau, -maxRate, maxRate);
      const hdgErr = wrap180(ctx.heading - track.desired);
      if (Math.abs(hdgErr) > 70) {
        // pointing the wrong way: turn toward the desired track first
        bankCmd = hdgBank(track.desired + (Math.asin(clamp(desiredRate / V, -0.7, 0.7)) / DEG));
      } else {
        const want = Math.asin(clamp(desiredRate / V, -0.75, 0.75));
        const have = Math.asin(clamp(this.xtkRate / V, -0.95, 0.95));
        // heading change needed -> bank; turn rate = g tan(phi) / V
        const dPsi = (want - have) / DEG;
        bankCmd = clamp(dPsi * 1.1, -lim, lim);
      }
    } else bankCmd = 0; // nav signal lost: wings level

    // Roll servo: bank -> roll-rate command -> aileron (rate limited, smooth)
    const pCmd = clamp(0.45 * (bankCmd - ctx.bank), -4.5, 4.5);
    const pErr = pCmd - ctx.rollRate;
    this.rollI = clamp(this.rollI + 0.012 * pErr * dt, -0.15, 0.15);
    const ailT = clamp(0.035 * pErr + this.rollI, -0.35, 0.35);
    this.ail = approach(this.ail, ailT, 0.8 * dt);
    fm.controls.roll = this.ail;

    // ---- Vertical ----
    const vs = ctx.vs; // fpm
    // Altitude capture (ALT ARM)
    if (this.armAlt && this.vertical === 'VS') {
      const err = ap.altTarget - ctx.alt;
      const zone = Math.max(40, Math.abs(vs) / 5);
      if (Math.abs(err) < zone && (Math.sign(err) === Math.sign(vs) || Math.abs(err) < 40)) {
        this.vertical = 'ALT';
        this.altHold = ap.altTarget;
        this.armAlt = false;
      }
    }
    // Glideslope arming (once the receiver shows a localizer) and capture
    if (this.gsWanted && nav.isLoc && this.vertical !== 'GS' && (this.lateral === 'APR' || this.armLat === 'APR')) this.armGs = true;
    if (this.armGs && this.lateral === 'APR' && nav.gsValid && nav.gs < 0.12) {
      this.vertical = 'GS';
      this.armGs = false;
      this.gsWanted = false;
      this.armAlt = false;
    }
    if (this.vertical === 'GS' && (!nav.gsValid || this.lateral !== 'APR')) {
      // glideslope lost: hold the current vertical speed
      this.vertical = 'VS';
      ap.vsTarget = clamp(Math.round(vs / 100) * 100, -VS_LIMIT, VS_LIMIT);
    }
    let vsCmd; // fpm
    if (this.vertical === 'ALT') {
      vsCmd = clamp((this.altHold - ctx.alt) * 5, -700, 700);
    } else if (this.vertical === 'GS') {
      const gsAngle = (nav.gsAngle || 3) * DEG;
      const base = -ctx.gs * Math.tan(gsAngle); // m/s along the path
      const corr = clamp(-(nav.gsHeight || 0) / 12, -3, 3);
      vsCmd = clamp((base + corr) * 196.85, -VS_LIMIT, 500);
    } else vsCmd = ap.vsTarget;

    const gamCmd = Math.asin(clamp((vsCmd / 196.85) / V, -0.4, 0.4)) / DEG;
    const gam = Math.asin(clamp((vs / 196.85) / V, -0.6, 0.6)) / DEG;
    const ge = gamCmd - gam;
    this.thetaBase = clamp(this.thetaBase + 0.35 * ge * dt, -10, 15);
    const thetaCmd = clamp(this.thetaBase + 0.9 * ge, -10, 15);
    const sc = clamp((50 / V) ** 2, 0.5, 2.5);
    const elevT = clamp(sc * (0.05 * (thetaCmd - ctx.pitch) - 0.035 * ctx.pitchRate), -0.5, 0.5);
    this.elev = approach(this.elev, elevT, 0.5 * dt);
    fm.controls.pitch = this.elev;
    // Auto-trim: run the trim to unload the pitch servo (slow electric trim, deadband)
    if (Math.abs(this.elev) > 0.01) fm.controls.trim = clamp(fm.controls.trim + clamp(this.elev * 0.3, -0.04, 0.04) * dt, -1, 1);
  }

  annunciation(st, powered) {
    const armed = [];
    if (this.armLat) armed.push(this.armLat);
    if (this.armGs) armed.push('GS');
    if (this.armAlt) armed.push('ALT');
    let display = '';
    let left = '', mid = '', right = '';
    if (powered) {
      if (this.on) {
        left = this.lateral + (this.armLat ? ' ' + this.armLat + ' ARM' : '');
        mid = this.vertical + (this.armGs ? ' GS ARM' : '') + (this.armAlt ? ' ALT ARM' : '');
      } else if (this.discTimer > 0 && Math.floor(this.discTimer * 2) % 2 === 0) left = 'AP';
      if (this.baroTimer > 0) right = `${st.altimeter.baro.toFixed(2)} IN`;
      else if (this.on && this.vertical === 'VS' && this.showVsTimer > 0) right = `${st.ap.vsTarget > 0 ? '+' : ''}${st.ap.vsTarget} FPM`;
      else right = `${st.ap.altTarget} FT`;
      display = [left, mid, right].filter(Boolean).join('  ');
    }
    return {
      on: this.on,
      lateral: this.lateral,
      vertical: this.vertical,
      armed,
      altTarget: st.ap.altTarget,
      vsTarget: st.ap.vsTarget,
      altHold: this.altHold,
      display,
      lcd: { left, mid, right },
      powered,
      disconnectAlert: this.discTimer > 0,
    };
  }
}
