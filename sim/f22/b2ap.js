// B-2A autopilot / autothrottle for the jets page (the real aircraft has an AP with altitude / heading / speed holds;
// its control panel layout is not public, so the cockpit puts it on the centre stack, see docs/B2_COCKPIT.md).
// Commands are stick inputs on top of the FCS (fcs.js: centred stick = hold flight path / bank), like acls.js:
//   ALT hold: flight-path command from the altitude error (max +-6 deg), stick from the path error + pitch damping
//   HDG hold: bank command from the heading error (max 25 deg), stick from the bank error
//   A/T: throttle PI on calibrated airspeed
// A real stick input (> 0.3) disconnects the AP (main.js), the throttle keys disconnect the A/T.
const DEG = Math.PI / 180, FT = 3.28084;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => ((a + 540) % 360) - 180;

export class B2Autopilot {
  constructor(fm) { this.fm = fm; this.on = false; this.at = false; this.alt = null; this.hdg = null; this.spd = null; this.ti = 0; Object.assign(this, { vs: null, nav: true, bank: 25, turb: false, spdMin: 150, spdMax: 480, dial: {} }); } // vs: selected climb rate (ft/min) or null, nav: follow the destination
  engage(r) {
    if (this.fm.onGround) return 'Otopilot yerde devreye girmez';
    this.on = true; this.vs = null; this.nav = true; this.alt = Math.round(r.altitude / 100) * 100; this.hdg = Math.round(r.heading) % 360;
    return `OTOPİLOT AÇIK · ALT ${this.alt} ft · HDG ${String(this.hdg).padStart(3, '0')}`;
  }
  disengage(msg = 'OTOPİLOT KAPALI') { this.on = false; return msg; }
  toggle(r) { return this.on ? this.disengage() : this.engage(r); }
  toggleAT(r, thr) {
    if (this.at) { this.at = false; return 'OTOMATİK GAZ KAPALI'; }
    if (this.fm.onGround) return 'Otomatik gaz yerde devreye girmez';
    this.at = true; this.spd = Math.round(r.ias / 5) * 5; this.ti = thr;
    return `OTOMATİK GAZ AÇIK · ${this.spd} kt`;
  }
  // nudges from the centre-stack knobs
  bumpAlt(d) { if (this.alt == null) return; this.alt = clamp(this.alt + d, 1000, 50000); }
  bumpHdg(d) { if (this.hdg == null) return; this.hdg = (this.hdg + d + 360) % 360; }
  bumpSpd(d) { if (this.spd == null) return; this.spd = clamp(this.spd + d, this.spdMin, this.spdMax); }

  // keys and knobs of a flight control panel (C-17): the windows can be set with the autopilot off, AP ON then flies to them.
  // k: alt, hdg, spd, vs (+ step d), bank, ap, at, atOff, altHold, hdgHold, spdHold, lnav, vnav, turb; dest: a destination is set
  panel(k, d, r, thr, dest) {
    const h3 = (v) => String(v).padStart(3, '0'), D = this.dial;
    switch (k) {
      case 'alt': this.alt = clamp((this.alt ?? Math.round(r.altitude / 100) * 100) + d, 500, 45000); D.alt = !this.on; return `ALT ${this.alt} ft`;
      case 'hdg': this.hdg = (Math.round(this.hdg ?? r.heading) + d + 360) % 360; D.hdg = !this.on; if (this.on) this.nav = false; return `HDG ${h3(this.hdg)}`;
      case 'spd': this.spd = clamp((this.spd ?? Math.round(r.ias / 5) * 5) + d, this.spdMin, this.spdMax); D.spd = !this.at; return `SPD ${this.spd} kt`;
      case 'vs': this.vs = clamp((this.vs ?? 0) + d, -6000, 6000) || null; return this.vs == null ? 'V/S kapalı' : `V/S ${this.vs > 0 ? '+' : ''}${this.vs} ft/dk`;
      case 'bank': this.bank = d; return `Yatış sınırı ${d}°`;
      case 'ap': {
        if (this.on) return this.disengage(); const a = D.alt ? this.alt : null, h = D.hdg ? this.hdg : null, v = this.vs, t = this.engage(r); if (!this.on) return t;
        if (a != null) { this.alt = a; this.vs = v; } if (h != null) { this.hdg = h; this.nav = false; } D.alt = D.hdg = false; return `OTOPİLOT AÇIK · ALT ${this.alt} ft · ${this.nav && dest ? 'LNAV' : 'HDG ' + h3(this.hdg)}`;
      }
      case 'at': { const s = D.spd ? this.spd : null, t = this.toggleAT(r, thr); if (this.at && s != null) { this.spd = s; D.spd = false; return `OTOMATİK GAZ AÇIK · ${s} kt`; } return t; }
      case 'atOff': if (!this.at) return ''; this.at = false; return 'OTOMATİK GAZ KAPALI';
      case 'altHold': this.alt = Math.round(r.altitude / 100) * 100; this.vs = null; D.alt = !this.on; return `ALT HOLD ${this.alt} ft`;
      case 'hdgHold': this.hdg = Math.round(r.heading) % 360; this.nav = false; D.hdg = !this.on; return `HDG HOLD ${h3(this.hdg)}`;
      case 'spdHold': this.spd = clamp(Math.round(r.ias), this.spdMin, this.spdMax); if (!this.at) { const s = this.spd, t = this.toggleAT(r, thr); this.spd = s; if (!this.at) return t; } return `SPD HOLD ${this.spd} kt`;
      case 'lnav': if (!dest) return "LNAV: önce üstteki 'Nereye?' ile hedef seç"; this.nav = true; D.hdg = false; return this.on ? 'LNAV: hedefe uçuyor' : 'LNAV hazır, otopilotu aç';
      case 'vnav': this.vs = null; return 'VNAV: seçilen irtifaya serbest tırmanış / alçalış';
      case 'turb': this.turb = !this.turb; return this.turb ? 'TURB AÇIK: yumuşak uçuş' : 'TURB KAPALI';
      default: return '';
    }
  }

  // r: fm.instruments(env); writes pilot.pitch / roll; returns the throttle (or null without A/T)
  fly(pilot, r, dt, thr) {
    const fm = this.fm;
    if (this.on) {
      const vs = fm.vel[1], spd = Math.hypot(fm.vel[0], fm.vel[1], fm.vel[2]) || 1;
      const gamma = Math.asin(clamp(vs / spd, -1, 1)) / DEG;
      const err = this.alt / FT - fm.pos[1], gl = this.turb ? 3 : 6, bl = this.turb ? 15 : this.bank;
      let gCmd = clamp(err / 40, -gl, gl);
      if (this.vs) { const g1 = clamp(Math.asin(clamp((this.vs * 0.00508) / spd, -0.3, 0.3)) / DEG, -gl * 1.5, gl * 1.5); if (Math.sign(err) === Math.sign(this.vs) && Math.abs(gCmd) < Math.abs(g1)) this.vs = null; else gCmd = g1; } // (altitude capture ends V/S)
      pilot.pitch = clamp((gCmd - gamma) * 0.09 - fm.w[0] * 0.6, -0.5, 0.5);
      const bankCmd = clamp(wrap(this.hdg - r.heading) * 1.5, -bl, bl);
      pilot.roll = clamp((bankCmd - r.bank) * 0.03, -0.5, 0.5);
      pilot.yaw = 0;
    }
    if (!this.at) return null;
    const e = this.spd - r.ias;
    this.ti = clamp(this.ti + e * 0.004 * dt, 0.05, 1);
    return clamp(this.ti + e * 0.03, 0, 1);
  }
}
