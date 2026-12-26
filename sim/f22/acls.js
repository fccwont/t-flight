// ACLS — automatic carrier landing for the F-22 (carrier only). Flies the whole recovery from anywhere:
//   TRANSIT   to the gate 10 NM astern on the final bearing (2 500 ft, 300 kt)
//   APPROACH  onto the centreline, 1 200 ft, slowing; gear / hook / flaps down at 4.5 NM
//   GLIDE     3.5 deg glide slope captured from below, on-speed AoA held with the throttle (auto-throttle)
//   BALL      the last 0.6 NM (tighter lineup, small bank)
//   TRAP      wire caught -> idle once stopped
// plus wave-off (bad lineup / low close in) and bolter (touched the deck without a wire): MIL, climb, go round again.
// Outer loops command the stick the FLCS flies (pitch = g command via the flight path angle, roll = roll rate via
// bank angle). Any real stick input disengages it (checked by the caller); fly() runs at a fixed 60 Hz inside the physics loop. Panel: #acls (dark avionics page), updated a few times a second.
const DEG = Math.PI / 180, NM = 1852, FT = 3.28084, KT = 1.94384;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (d) => ((d % 360) + 540) % 360 - 180;

export const PHASES = [['transit', 'TRANSİT'], ['approach', 'YAKLAŞMA'], ['glide', 'SÜZÜLÜŞ'], ['ball', 'TOP'], ['trap', 'TEL']];

export class ACLS {
  constructor({ fm, fcs, carrier, env, ctl, mil, onSpeed, panel }) {
    Object.assign(this, { fm, fcs, carrier, env, ctl, mil, onSpeed, panel });
    this.active = false;
    this.phase = 'transit';
    this.cmd = {};
    this.uiT = 0;
  }

  engage() {
    const fm = this.fm;
    if (fm.onGround || fm.crashed) return 'ACLS yalnız havada devreye girer';
    this.active = true;
    this.ti = fm.controls.throttle;
    this.phase = 'transit';
    this.goT = 0;
    this.doneT = 0;
    this.note = '';
    this.needGate = false;
    this.out = null;
    return 'ACLS DEVREDE — gemiye otomatik iniş';
  }
  disengage(why = 'ACLS ayrıldı') {
    if (!this.active) return '';
    this.active = false;
    this.ctl.sb(0);
    this._ui(true);
    return why;
  }

  // pilot: { pitch, roll, yaw } from the stick (overwritten while engaged); cv: last carrier.update() output
  fly(pilot, dt, cv) {
    if (!this.active || dt <= 0) { this._ui(); return; }
    const fm = this.fm, c = this.carrier, L = c.L, fcs = this.fcs;
    if (fm.crashed) { this.disengage('ACLS: uçak kayıp'); return; }
    const r = fm.instruments(this.env);
    const vx = fm.vel[0], vz = fm.vel[2], hs = Math.hypot(vx, vz);
    const gamma = Math.atan2(fm.vel[1], Math.max(hs, 1)) / DEG;
    const track = hs > 5 ? (Math.atan2(vx, -vz) / DEG + 360) % 360 : r.heading;
    const alt = fm.pos[1];
    const td = L.wires[L.targetWire - 1] + 4;
    const [u, v] = c.landingUV(fm.pos[0], fm.pos[2]);
    const dist = td - u; // m to the touchdown point, + = astern
    const hdgF = c.landingPoint(0).heading;
    const elev = cv?.elev ?? Math.atan2(alt - (c.deckY + 4.2), Math.max(dist, 1)) / DEG;
    const kcas = r.ias;
    const st = c.state;
    let hdgCmd = hdgF, altCmd = null, gCmd = 0, spdCmd = 250, aoaMode = false, bankLim = 30;
    // ---- phase changes ----
    const onCourse = Math.abs(wrap(track - hdgF)) < 70;
    if (st.arrest) this.phase = 'trap';
    else if (this.phase === 'trap' && !st.arrest) this.phase = 'transit';
    // bolter: rolling on the deck with no wire for a moment (the mains touch before the hook reaches the wires)
    this.deckT = fm.onGround && !st.arrest ? (this.deckT || 0) + dt : 0;
    if (this.phase !== 'trap' && this.phase !== 'goround' && this.deckT > 0.6 && hs > 35) {
      this.phase = 'goround'; this.goT = 0; this.note = 'BOLTER — tekrar';
    }
    const gate = c.landingPoint(td - 10 * NM), gateD = Math.hypot(gate.x - fm.pos[0], gate.z - fm.pos[2]);
    if (this.phase === 'transit') {
      // join the final when pointing at the ship inside the cone astern, or at the gate (turns in from there)
      // (after an unstable approach / go-round it has to go all the way out to the gate first)
      if ((!this.needGate && onCourse && dist > 1.2 * NM && Math.abs(v) < dist * 0.4) || gateD < 1.5 * NM) { this.phase = 'approach'; this.needGate = false; }
    }
    const aligned = onCourse && Math.abs(v) < 250 + dist * 0.08;
    if (this.phase === 'approach' && cv?.icls && aligned && dist < 6 * NM && (elev <= L.glide + 0.05 || (dist < 3.5 * NM && elev > L.glide + 0.3))) this.phase = 'glide';
    if ((this.phase === 'glide') && !(onCourse && Math.abs(v) < 400 + dist * 0.15)) this.phase = 'approach';
    if (this.phase === 'glide' && dist < 0.6 * NM) this.phase = 'ball';
    if (this.phase === 'glide' || this.phase === 'ball') this.note = '';
    if ((this.phase === 'glide' || this.phase === 'ball') && dist < 0.4 * NM && dist > 60 && (Math.abs(v) > 12 || elev < L.glide - 1.0)) {
      this.phase = 'goround'; this.goT = 0; this.note = 'WAVE OFF — tekrar';
    }
    // ---- per phase commands ----
    const lineupHdg = (soft) => hdgF - clamp(Math.atan2(v, clamp(dist * soft, 160, 3000)) / DEG, -35, 35);
    if (this.phase === 'transit') {
      hdgCmd = (Math.atan2(gate.x - fm.pos[0], -(gate.z - fm.pos[2])) / DEG + 360) % 360;
      altCmd = 2500 / FT; spdCmd = 300; bankLim = 45;
      this._config(false);
    } else if (this.phase === 'approach') {
      hdgCmd = lineupHdg(0.35);
      altCmd = 1200 / FT; spdCmd = dist > 9 * NM ? 260 : 190; bankLim = 30;
      // unstable (still high / fast at 5 NM): break it off, go back out to the gate and come in again
      if (dist < 5 * NM && dist > 2 * NM && (alt > 2200 / FT || kcas > 260)) { this.phase = 'transit'; this.needGate = true; this.note = 'KARARSIZ YAKLAŞMA — tekrar'; }
      if (dist < 4.5 * NM) this._config(true);
      aoaMode = this.fm.gearPos > 0.95;
    } else if (this.phase === 'glide' || this.phase === 'ball') {
      hdgCmd = lineupHdg(this.phase === 'ball' ? 0.5 : 0.35);
      // the hook point flies the 3.5 deg line to just short of wire 2 (no flare: the hook has to be on the deck as it
      // crosses the wires). Error gain: ~2 deg per deg off the path far out, capped at 0.25 deg per metre close in.
      const hb = c.hookTip(fm.spec, st.hookPos ?? 1), q = fm.q;
      const tx = 2 * (q[1] * hb[2] - q[2] * hb[1]), ty = 2 * (q[2] * hb[0] - q[0] * hb[2]), tz = 2 * (q[0] * hb[1] - q[1] * hb[0]);
      const wx = fm.pos[0] + hb[0] + q[3] * tx + q[1] * tz - q[2] * ty, wy = fm.pos[1] + hb[1] + q[3] * ty + q[2] * tx - q[0] * tz, wz = fm.pos[2] + hb[2] + q[3] * tz + q[0] * ty - q[1] * tx;
      const [tu] = c.landingUV(wx, wz), aim = L.wires[1] - 10; // hook on the deck 10 m short of wire 2 (flare from ground effect carries it on)
      const hT = Math.max(0, (aim - tu) * Math.tan(L.glide * DEG)), hNow = wy - c.deckY;
      gCmd = -L.glide - clamp((hNow - hT) * Math.min(0.25, 115 / Math.max(aim - tu, 1)), -3, 3);
      // wave-off from the hook: well below the line before the ramp (ramp strike) or far too high close in
      if ((tu < -25 && tu > -260 && hNow < hT - 3) || (tu > -400 && tu < 0 && hNow > hT + 10)) { this.phase = 'goround'; this.goT = 0; this.note = 'WAVE OFF — tekrar'; }
      // no dive at the deck: close in the sink is limited (a high pass is better than a ramp strike)
      if (dist < 0.6 * NM) gCmd = Math.max(gCmd, -L.glide - 1.2);
      // and at the deck never more than ~950 ft/min of sink (the gear takes it; a high pass becomes a bolter, not a crash)
      if (tu > -300) gCmd = Math.max(gCmd, -Math.atan2(4.8, Math.max(hs, 30)) / DEG);
      this.hookH = hNow; this.hookT = hT; this.hookU = tu;
      bankLim = this.phase === 'ball' ? 8 : 15;
      this._config(true);
      aoaMode = true;
    } else if (this.phase === 'trap') {
      spdCmd = 0;
      if (st.arrest?.stopped) { this.doneT += dt; if (this.doneT > 1.5) { this.msg = this.disengage(`ACLS: ${st.arrest.wire}. tel yakalandı — iniş tamam`); return; } }
    } else if (this.phase === 'goround') {
      // MIL, wings level on the deck heading, climb to 1 200 ft, then fly the pattern again
      this.goT += dt;
      hdgCmd = hdgF; gCmd = fm.onGround ? 0 : 8; bankLim = 10;
      if (!fm.onGround && alt > 900 / FT && this.goT > 6) { this.phase = 'transit'; this.needGate = true; }
    }
    // ---- vertical: flight path angle -> stick ----
    if (altCmd != null) gCmd = clamp((altCmd - alt) / 25, -8, 8);
    if (this.phase === 'trap') { pilot.pitch = 0; pilot.roll = 0; }
    else if (this.phase === 'goround' && fm.onGround) { pilot.pitch = 0.7; pilot.roll = 0; }
    else {
      const gs = this.phase === 'glide' || this.phase === 'ball';
      // over the round-down / deck with the hook still above its line: push (ground effect over the deck would float
      // it past the wires — no flare on a carrier)
      // a small integral only over the last ~150 m (reset before), so ground effect over the deck can not float it
      this.gi = gs && this.hookU > -150 ? clamp((this.gi || 0) + (gCmd - gamma) * dt * 0.08, -0.2, 0.2) : 0;
      // sink-rate protection near the deck: > 5 m/s with the hook below 8 m -> ease the nose up (power: below)
      this.sinkHi = gs && this.hookH < 8 && fm.vel[1] < -5;
      pilot.pitch = clamp((gCmd - gamma) * (gs ? 0.07 : 0.05) + this.gi - fm.w[0] * 0.25 + (this.sinkHi ? 0.12 : 0), gs && this.hookU > -150 ? -0.3 : -0.55, 0.55);
      // ---- lateral: track -> bank -> roll rate ----
      const bankCmd = clamp(wrap(hdgCmd - track) * 2, -bankLim, bankLim);
      pilot.roll = clamp((bankCmd - r.bank) * 0.035, -0.6, 0.6);
    }
    pilot.yaw = 0;
    this.out = { pitch: pilot.pitch, roll: pilot.roll, yaw: 0 };
    // ---- throttle: speed hold, or on-speed AoA with the gear down ----
    const mil = this.mil;
    if (this.phase === 'trap') this.ti = hs < 30 ? 0 : Math.min(this.ti, mil); // in the wire: idle as it slows (MIL against the wire drags the jet back over the stern)
    else if (this.phase === 'goround') this.ti = mil;
    else if (aoaMode) {
      this.ti = clamp(this.ti + ((fcs.alpha - this.onSpeed) * 0.01 + (gCmd - gamma) * 0.01) * dt * 2 + (this.sinkHi ? 1.5 * dt : 0), 0, mil);
    } else {
      const err = spdCmd - kcas;
      this.ti = clamp(this.ti + err * 0.01 * dt, 0.05, mil);
      this.ctl.sb(err < -15 ? 1 : 0);
    }
    // fast on the approach (AoA well under on-speed): speedbrake out until it settles
    if (aoaMode) this.ctl.sb(fcs.alpha < this.onSpeed - 3 ? 1 : fcs.alpha > this.onSpeed - 1 ? 0 : this.ctl.sbOn() ? 1 : 0);
    const err = aoaMode ? 0 : spdCmd - kcas;
    // auto-throttle damping: proportional on AoA and path error (the integral alone hunts: +-2 m on the glide slope)
    const pa = aoaMode && (this.phase === 'glide' || this.phase === 'ball' || this.phase === 'approach') ? (fcs.alpha - this.onSpeed) * 0.06 + (gCmd - gamma) * 0.15 : 0;
    fm.controls.throttle = this.phase === 'trap' || this.phase === 'goround' || aoaMode ? clamp(this.ti + pa, 0, mil) : clamp(this.ti + err * 0.008, 0, mil);
    this.cmd = { hdg: hdgCmd, alt: altCmd, gamma: gCmd, spd: aoaMode ? null : spdCmd, aoa: aoaMode, dist, v, elev, kcas, alpha: fcs.alpha, track, altNow: alt };
    this._ui();
  }

  _config(on) {
    if (!on) return;
    this.ctl.gear(1);
    this.ctl.hook(1);
    this.fm.controls.flaps = 1;
  }

  // ---------- panel ----------
  _ui(force) {
    const el = this.panel;
    if (!el) return;
    el.classList.toggle('on', this.active);
    if (!force && (this.uiT = (this.uiT + 1) % 6)) return;
    if (!this.active) { el.innerHTML = '<div class="ac-off"><b>ACLS</b> KAPALI · <kbd>Shift</kbd>+<kbd>A</kbd> gemiye otomatik iniş</div>'; return; }
    const k = this.cmd, fm = this.fm, L = this.carrier.L;
    const ph = PHASES.map(([id, n]) => `<span class="${this.phase === id ? 'cur' : PHASES.findIndex((p) => p[0] === this.phase) > PHASES.findIndex((p) => p[0] === id) ? 'done' : ''}">${n}</span>`).join('');
    const f = (x, d = 0) => (x == null || !isFinite(x) ? '—' : x.toFixed(d));
    const gs = k.elev != null ? k.elev - L.glide : null;
    const lu = k.v;
    // deviation box: glide slope (vertical) and lineup (horizontal), full scale 1 deg / 30 m
    const gx = clamp(-(lu ?? 0) / 30, -1, 1), gy = clamp(-(gs ?? 0) / 1, -1, 1);
    const near = k.dist != null && k.dist < 10 * NM;
    const yes = (b) => (b ? '<i class="g">DN</i>' : '<i>UP</i>');
    el.innerHTML = `
      <div class="ac-h"><b>ACLS</b><span>OTOMATİK GEMİ İNİŞİ</span><em>${this.phase === 'goround' ? 'PAS' : 'CPL'}</em></div>
      <div class="ac-ph">${ph}</div>
      ${this.note ? `<div class="ac-note">${this.note}</div>` : ''}
      <div class="ac-g">
        <div class="ac-t">
          <div><label>CVN</label><b>${f(k.dist / NM, 1)}</b><small>NM</small></div>
          <div><label>HDG</label><b>${f((k.track + 360) % 360)}</b><small>CMD ${f((k.hdg + 360) % 360)}</small></div>
          <div><label>ALT</label><b>${f(k.altNow * FT)}</b><small>${k.alt != null ? 'CMD ' + f(k.alt * FT) : 'FPA ' + f(k.gamma, 1) + '°'}</small></div>
          <div><label>SPD</label><b>${f(k.kcas)}</b><small>${k.aoa ? 'AOA ' + f(k.alpha, 1) + '° / ' + this.onSpeed : 'CMD ' + f(k.spd)}</small></div>
          <div><label>THR</label><b>${f(fm.controls.throttle * 100)}</b><small>%</small></div>
        </div>
        <div class="ac-dev ${near ? '' : 'dim'}">
          <div class="ac-box"><i class="h" style="top:${50 + gy * 42}%"></i><i class="v" style="left:${50 + gx * 42}%"></i></div>
          <small>GS ${near && gs != null ? (gs >= 0 ? '+' : '') + gs.toFixed(1) + '°' : '—'}<br>LU ${near ? (lu >= 0 ? 'R' : 'L') + Math.abs(lu).toFixed(0) + 'm' : '—'}</small>
        </div>
      </div>
      <div class="ac-cfg">GEAR ${yes(fm.gearPos > 0.98)} HOOK ${yes(this.ctl.hookDown())} FLAP ${yes(fm.flap > 0.5)} SB ${this.ctl.sbOn() ? '<i class="a">OUT</i>' : '<i>IN</i>'}</div>
      <div class="ac-f"><kbd>Shift</kbd>+<kbd>A</kbd> ayır · lövyeye dokunmak ayırır</div>`;
  }
}
