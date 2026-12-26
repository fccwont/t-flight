// Airbus A380-800 glass cockpit: live canvases on the FlightGear A380-omega display faces (a380Cockpit.js layout).
// Eight portrait LCDs as on the real deck + ISIS + clock + the FCU windows:
// - PFD (x2): Airbus FMA (5 columns: A/THR, vertical, lateral, approach, AP / FD / A/THR status; armed modes blue),
//   attitude with the sidestick-order-free FD bars, speed tape (VLS / alpha-prot bands, speed trend, target: magenta
//   managed / blue selected), altitude tape (FCU altitude), V/S, heading tape, ILS scales, QNH / STD, Mach
// - ND (x2): the shared ND (b737Displays.nd: ROSE / ARC / PLAN map, route to the LNAV destination, navaids, airports)
//   + the A380 vertical display strip (terrain profile under the flight path)
// - EWD: 4 x Trent 970 thrust (N1 %) arcs with the THR limit, EGT, FOB, slat / flap indicator (CONF), ECAM alerts /
//   memos (warnings red, cautions amber, memos green)
// - SD: ENG, APU, BLEED, COND, PRESS, EL/AC, EL/DC, FUEL, HYD, F/CTL, WHEEL, DOOR (ECP keys), permanent data line
// - MFD (x2, KCCU): FMS ACTIVE / F-PLN + PERF (V-speeds, LNAV destination), the left one the electronic checklist
//   with C/L (ECP); ISIS: standby attitude / speed / altitude
// Main displays need AC power; on batteries only the captain's PFD, the EWD and the ISIS stay lit (a380Deck.duOn).
import { B779Displays } from '../b779/b779Displays.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const pad = (n, w) => String(Math.round(n)).padStart(w, '0');
const C = { white: '#f4f4f4', green: '#28e04a', blue: '#33c8ff', cyan: '#33c8ff', magenta: '#ff4cf0', amber: '#ffaa10', red: '#ff3434', grey: '#7d838c', dim: '#3c4046', sky: '#2c7ad6', gnd: '#8c5a28', yellow: '#ffee30' };
const KG = 0.45359237;
const F = (sz, b = '') => `${b}${sz}px "Arial Narrow", Arial, sans-serif`;

export class A380Displays extends B779Displays {
  // PFDs at half the frame rate each (smooth tapes), the other screens one per frame round-robin, FCU windows slow
  update(dt, r, inside) {
    if (!inside || !r) return;
    this.t += dt;
    this.frame++;
    const powered = !!r.powered, ctl = this.ctl;
    const draw = (n) => { const S = this.screens[n]; if (S) this._draw(n, S, r, powered && (ctl?.duOn?.(n) ?? true)); };
    draw(this.frame % 2 ? 'pfdR' : 'pfdL');
    const rest = this._rest || (this._rest = Object.keys(this.screens).filter((n) => !n.startsWith('pfd') && !n.startsWith('fcu')));
    draw(rest[this.frame % rest.length]);
    if (this.frame % 6 === 0) { const f = this._fcu || (this._fcu = Object.keys(this.screens).filter((n) => n.startsWith('fcu'))); draw(f[(this.frame / 6) % f.length]); }
  }

  _draw(n, S, r, powered) {
    const g = S.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = n.startsWith('fcu') ? '#0d0e0c' : '#000';
    g.fillRect(0, 0, S.w, S.h);
    if (powered) {
      g.save();
      g.scale(S.w / 512, S.w / 512);
      const H = S.h * (512 / S.w);
      g.textBaseline = 'middle';
      if (n.startsWith('pfd')) this.pfdA(g, r, n === 'pfdR', H);
      else if (n.startsWith('nd')) { this.nd(g, r, n === 'ndR'); this.vd(g, r, H); }
      else if (n === 'ewd') this.ewd(g, r, H);
      else if (n === 'sd') this.sd(g, r, H);
      else if (n.startsWith('mfd')) this.mfdA(g, r, H, n === 'mfdR');
      else if (n === 'isis') this.isis(g, r, H);
      else if (n === 'clock') this.clock(g, r, H);
      else if (n.startsWith('fcu')) this.fcuWin(g, n, H);
      g.restore();
    }
    S.tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------- PFD
  // ADIRS attitude (aligned: the true attitude; the PFD shows ATT until the alignment ends)
  _att(r) {
    const fm = this.fm, f = fm.forward, u = fm.up, rt = fm.right;
    if (!f || !u || !rt) return { pitch: r.pitch || 0, bank: r.bank || 0 };
    return { pitch: Math.asin(clamp(f[1], -1, 1)) / DEG, bank: Math.atan2(-rt[1], u[1]) / DEG };
  }
  pfdA(g, r, fo, H) {
    const ctl = this.ctl, D = ctl?.deck, fm = this.fm;
    const { pitch, bank } = this._att(r), ias = r.ias || 0, alt = r.altitude || 0;
    const cx = 236, cy = 270, ppd = 7.5;
    // --- FMA
    const A = D?.fma() || { thr: '', ver: '', lat: '', st: ['', '', ''] };
    g.strokeStyle = C.grey; g.lineWidth = 2;
    g.beginPath(); for (const x of [104, 206, 308, 410]) { g.moveTo(x, 6); g.lineTo(x, 84); } g.stroke();
    g.textAlign = 'center';
    const col = (x, t, c, y = 24, sz = 21) => { if (!t) return; g.font = F(sz); g.fillStyle = c; g.fillText(t, x, y); };
    col(54, A.thr, A.thrArm ? C.white : C.green);
    if (A.thrArm) { g.strokeStyle = C.white; g.lineWidth = 1.5; g.strokeRect(10, 12, 88, 24); }
    if (A.athrActive === false && ctl?.at?.arm && !A.thrArm) col(458, 'A/THR', C.blue, 70, 19);
    col(155, A.ver, C.green); col(155, A.verArm, C.blue, 52, 19);
    col(257, A.lat, C.green); col(257, A.latArm, C.blue, 52, 19);
    col(359, A.appr, C.white, 24, 18);
    col(460, A.st[0], C.white, 24, 19); col(460, A.st[1], C.white, 46, 19); col(460, A.st[2], A.athrActive ? C.white : C.blue, 68, 19);
    // --- attitude
    g.save();
    g.beginPath(); g.rect(130, 118, 212, 300); g.clip();
    g.translate(cx, cy); g.rotate(-bank * DEG);
    g.fillStyle = C.sky; g.fillRect(-420, -840 + pitch * ppd, 840, 840);
    g.fillStyle = C.gnd; g.fillRect(-420, pitch * ppd, 840, 840);
    g.strokeStyle = C.white; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-420, pitch * ppd); g.lineTo(420, pitch * ppd); g.stroke();
    g.font = F(16); g.fillStyle = C.white; g.textAlign = 'center';
    for (let p = -30; p <= 30; p += 2.5) {
      if (!p) continue;
      const y = (pitch - p) * ppd, w = p % 10 === 0 ? 64 : p % 5 === 0 ? 34 : 16;
      if (Math.abs(y) > 130) continue;
      g.beginPath(); g.moveTo(-w / 2, y); g.lineTo(w / 2, y); g.stroke();
      if (p % 10 === 0) { g.fillText(Math.abs(p), -w / 2 - 15, y); g.fillText(Math.abs(p), w / 2 + 15, y); }
    }
    g.restore();
    // bank scale (Airbus: 0 10 20 30 45 + the 67 deg protection marks)
    g.save(); g.translate(cx, cy);
    g.strokeStyle = C.white; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 128, (-90 - 45) * DEG, (-90 + 45) * DEG); g.stroke();
    for (const a of [-45, -30, -20, -10, 10, 20, 30, 45]) { const l = Math.abs(a) % 15 === 0 ? 14 : 8; g.save(); g.rotate(a * DEG); g.beginPath(); g.moveTo(0, -128); g.lineTo(0, -128 - l); g.stroke(); g.restore(); }
    g.strokeStyle = C.green; for (const a of [-67, 67]) { g.save(); g.rotate(a * DEG); g.beginPath(); g.moveTo(-4, -132); g.lineTo(4, -132); g.moveTo(-4, -138); g.lineTo(4, -138); g.stroke(); g.restore(); }
    g.fillStyle = C.yellow; g.beginPath(); g.moveTo(0, -128); g.lineTo(-9, -142); g.lineTo(9, -142); g.closePath(); g.fill();
    g.rotate(-bank * DEG);
    g.fillStyle = C.yellow; g.beginPath(); g.moveTo(0, -126); g.lineTo(-10, -112); g.lineTo(10, -112); g.closePath(); g.fill();
    // sideslip index
    const sl = clamp((r.slip || 0) * 3, -20, 20);
    g.fillRect(-10 + sl, -110, 20, 5);
    g.restore();
    // FD bars (green)
    if (ctl?.fd[fo ? 1 : 0] && (this.sys.ap.on || ctl.fd[0])) {
      const fd = ctl.fdCmd || { pitch: 0, roll: 0 };
      g.strokeStyle = C.green; g.lineWidth = 3;
      g.beginPath(); g.moveTo(cx - 70, cy - clamp(fd.pitch, -6, 6) * 10); g.lineTo(cx + 70, cy - clamp(fd.pitch, -6, 6) * 10);
      g.moveTo(cx + clamp(fd.roll, -12, 12) * 5, cy - 70); g.lineTo(cx + clamp(fd.roll, -12, 12) * 5, cy + 70); g.stroke();
    }
    // aircraft symbol (yellow, black outline)
    g.fillStyle = C.yellow; g.strokeStyle = '#000'; g.lineWidth = 2;
    for (const s of [-1, 1]) { g.beginPath(); g.rect(cx + s * 40 - (s > 0 ? 0 : 46), cy - 4, 46, 8); g.fill(); g.stroke(); }
    g.beginPath(); g.rect(cx - 5, cy - 5, 10, 10); g.fill(); g.stroke();
    // ILS scales (LS pb)
    const nav = r.nav1, ls = D?.s.efis[fo ? 1 : 0].ls;
    if (ls && nav?.valid && nav.isLoc) {
      g.strokeStyle = C.white; g.lineWidth = 1.5;
      for (let i = -2; i <= 2; i++) if (i) { g.beginPath(); g.arc(cx + i * 32, 432, 4, 0, 7); g.stroke(); }
      g.fillStyle = C.magenta; const lx = cx + clamp(nav.cdi, -1, 1) * 64;
      g.beginPath(); g.moveTo(lx, 424); g.lineTo(lx + 9, 432); g.lineTo(lx, 440); g.lineTo(lx - 9, 432); g.closePath(); g.fill();
      if (nav.gsValid) {
        for (let i = -2; i <= 2; i++) if (i) { g.beginPath(); g.arc(352, cy + i * 32, 4, 0, 7); g.stroke(); }
        const gy = cy - clamp(nav.gs, -1, 1) * 64;
        g.beginPath(); g.moveTo(352, gy - 9); g.lineTo(360, gy); g.lineTo(352, gy + 9); g.lineTo(344, gy); g.closePath(); g.fill();
      }
      g.font = F(17); g.fillStyle = C.magenta; g.textAlign = 'left'; g.fillText(`ILS ${(this.sys.state.nav1?.active ?? 0).toFixed(2)}`, 12, 520);
    }
    // --- speed tape
    const sx = 28, sw = 76, sy0 = 118, sy1 = 418, spx = 4.2;
    g.fillStyle = '#2b2f36'; g.fillRect(sx, sy0, sw, sy1 - sy0);
    g.save(); g.beginPath(); g.rect(sx, sy0, sw + 30, sy1 - sy0); g.clip();
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; g.font = F(19); g.textAlign = 'right';
    const v0 = Math.max(30, ias);
    for (let v = Math.floor((v0 - 40) / 10) * 10; v <= v0 + 40; v += 10) {
      if (v < 30) continue;
      const y = cy - (v - v0) * spx;
      g.beginPath(); g.moveTo(sx + sw - 12, y); g.lineTo(sx + sw, y); g.stroke();
      if (v % 20 === 0) g.fillText(pad(v, 3), sx + sw - 16, y);
    }
    // VLS (amber) / alpha prot (amber-black) / VMAX (red-black)
    const vs = fm.spec.vSpeeds || {}, cf = ctl?.flapIdx?.() ?? 0;
    const w = (fm.spec.mass + (fm.massDelta || 0)) / 1000, wk = Math.sqrt(w / 350);
    const vls = (cf >= 4 ? 128 : cf >= 2 ? 145 : cf >= 1 ? 160 : 200) * wk, vmax = [340, 263, 222, 196, 182, 182][cf] ?? 340;
    const by = (v) => cy - (v - v0) * spx;
    if (!fm.onGround) { g.fillStyle = C.amber; g.fillRect(sx + sw - 6, by(vls), 5, Math.max(0, sy1 - by(vls))); }
    for (let yy = by(vmax); yy > sy0 - 20; yy -= 14) { g.fillStyle = C.red; g.fillRect(sx + sw - 6, yy - 7, 5, 7); }
    // speed target (magenta managed / blue selected)
    const tgt = ctl?.mcp?.spd ?? 0, man = D?.s.fcu.spdMan;
    g.fillStyle = man ? C.blue : C.magenta;
    const ty = clamp(by(tgt), sy0 - 4, sy1 + 4);
    g.beginPath(); g.moveTo(sx + sw, ty); g.lineTo(sx + sw + 12, ty - 8); g.lineTo(sx + sw + 12, ty + 8); g.closePath(); g.fill();
    // V1 / VR on the ground
    if (fm.onGround) { g.fillStyle = C.blue; g.font = F(16); g.textAlign = 'left'; const v1 = vs.v1 || 145; g.fillText('1', sx + sw + 4, by(v1)); g.fillRect(sx + sw - 4, by(vs.vr || 150) - 2, 14, 4); }
    g.restore();
    // trend arrow (10 s)
    const tr = clamp(((ias - (this._iasPrev ?? ias)) / Math.max(1e-3, this.t - (this._tPrev ?? this.t - 0.1))) * 10, -60, 60);
    this._iasPrev = ias; this._tPrev = this.t;
    if (Math.abs(tr) > 2) { g.strokeStyle = C.yellow; g.lineWidth = 2; g.beginPath(); g.moveTo(sx + sw - 4, cy); g.lineTo(sx + sw - 4, cy - tr * spx); g.stroke(); }
    // yellow reference line
    g.fillStyle = C.yellow; g.fillRect(sx - 4, cy - 2, sw + 6, 4);
    // Mach / speed readouts
    g.font = F(20); g.textAlign = 'left';
    if ((r.mach || 0) > 0.5) { g.fillStyle = C.green; g.fillText(`.${pad((r.mach || 0) * 1000, 3).slice(0, 3)}`, 34, 440); }
    if (man) { g.fillStyle = C.blue; g.fillText(ctl.mcp.mach ? `M.${pad(tgt / 0.6, 3).slice(0, 2)}` : String(tgt), 36, 104); }
    // --- altitude tape
    const ax = 378, aw = 76, apx = 0.55;
    g.fillStyle = '#2b2f36'; g.fillRect(ax, sy0, aw, sy1 - sy0);
    g.save(); g.beginPath(); g.rect(ax, sy0, aw + 4, sy1 - sy0); g.clip();
    g.strokeStyle = C.white; g.fillStyle = C.white; g.font = F(17); g.textAlign = 'left';
    for (let a = Math.floor((alt - 400) / 100) * 100; a <= alt + 400; a += 100) {
      const y = cy - (a - alt) * apx;
      g.beginPath(); g.moveTo(ax, y); g.lineTo(ax + 10, y); g.stroke();
      if (a % 500 === 0) g.fillText(pad(a / 100, 3), ax + 14, y);
    }
    // FCU altitude (blue / magenta)
    const fa = ctl?.mcp?.alt ?? 0, fy = clamp(cy - (fa - alt) * apx, sy0 + 10, sy1 - 10);
    g.fillStyle = C.blue; g.fillRect(ax + 2, fy - 3, 8, 6);
    g.restore();
    if (Math.abs(fa - alt) > 700) { g.font = F(18); g.fillStyle = C.blue; g.textAlign = 'center'; g.fillText(String(fa), ax + 38, fa > alt ? 106 : 432); }
    // readout box
    g.fillStyle = '#000'; g.strokeStyle = C.yellow; g.lineWidth = 2; g.fillRect(ax - 2, cy - 18, aw + 18, 36); g.strokeRect(ax - 2, cy - 18, aw + 18, 36);
    g.fillStyle = C.green; g.font = F(24); g.textAlign = 'right'; g.fillText(pad(Math.floor(Math.max(0, alt) / 100), 3), ax + 52, cy);
    g.font = F(18); g.textAlign = 'left'; g.fillText(pad(Math.abs(alt) % 100, 2), ax + 55, cy);
    // QNH / STD
    const std = D?.s.efis[fo ? 1 : 0].baroStd, baro = this.sys.state.altimeter?.baro ?? 29.92;
    g.font = F(19); g.textAlign = 'center';
    if (std) { g.fillStyle = C.blue; g.strokeStyle = C.yellow; g.strokeRect(ax + 6, 436, 60, 26); g.fillText('STD', ax + 36, 449); }
    else { g.fillStyle = C.white; g.fillText('QNH', ax + 2, 449); g.fillStyle = C.blue; g.fillText(D?.s.efis[0].hpa ? String(Math.round(baro * 33.8639)) : baro.toFixed(2), ax + 58, 449); }
    // radio altitude
    if (!fm.onGround && (r.agl ?? 9999) < 2500) { g.font = F(24); g.fillStyle = (r.agl ?? 0) < 400 ? C.amber : C.green; g.textAlign = 'center'; g.fillText(String(Math.round((r.agl ?? 0) / 10) * 10), cx, 398); }
    // V/S
    const vsi = r.vsi || 0, vx = 462;
    g.fillStyle = '#2b2f36'; g.beginPath(); g.moveTo(vx, 150); g.lineTo(vx + 30, 170); g.lineTo(vx + 30, 370); g.lineTo(vx, 390); g.closePath(); g.fill();
    const vy = (f) => cy - Math.sign(f) * (1 - Math.exp(-Math.abs(f) / 1800)) * 110;
    g.strokeStyle = C.white; g.lineWidth = 1.5;
    for (const f of [-6000, -2000, -1000, -500, 500, 1000, 2000, 6000]) { const y = vy(f); g.beginPath(); g.moveTo(vx, y); g.lineTo(vx + 7, y); g.stroke(); }
    g.strokeStyle = Math.abs(vsi) > 6000 ? C.amber : C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(vx + 40, cy); g.lineTo(vx + 8, vy(vsi)); g.stroke();
    if (Math.abs(vsi) > 200) { g.font = F(17); g.fillStyle = C.green; g.textAlign = 'center'; g.fillText(String(Math.round(Math.abs(vsi) / 100)), vx + 20, vsi > 0 ? vy(vsi) - 12 : vy(vsi) + 12); }
    // --- heading tape
    const hdg = r.heading || 0, hy = 470;
    g.fillStyle = '#2b2f36'; g.fillRect(130, hy, 212, 44);
    g.save(); g.beginPath(); g.rect(130, hy, 212, 44); g.clip();
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; g.font = F(18); g.textAlign = 'center';
    for (let a = Math.floor((hdg - 25) / 5) * 5; a <= hdg + 25; a += 5) {
      const x = cx + wrap180(a - hdg) * 4.2;
      g.beginPath(); g.moveTo(x, hy); g.lineTo(x, hy + (a % 10 ? 7 : 12)); g.stroke();
      if (a % 10 === 0) g.fillText(String(((a % 360) + 360) % 360 / 10), x, hy + 28);
    }
    if (ctl) { const bx = cx + clamp(wrap180(ctl.mcp.hdg - hdg), -26, 26) * 4.2; g.fillStyle = C.blue; g.beginPath(); g.moveTo(bx, hy); g.lineTo(bx - 7, hy + 10); g.lineTo(bx + 7, hy + 10); g.closePath(); g.fill(); }
    g.restore();
    g.fillStyle = C.yellow; g.fillRect(cx - 1.5, hy - 8, 3, 18);
    // warnings
    g.textAlign = 'center';
    if (r.stickShaker || r.stallWarning) { g.font = F(26, 'bold '); g.fillStyle = C.red; g.fillText('STALL', cx, 200); }
    if (r.overspeed) { g.font = F(22, 'bold '); g.fillStyle = C.red; g.fillText('OVERSPEED', cx, 340); }
    if (D && !D.s.irs.every((x) => x === 2)) { g.fillStyle = '#000'; g.fillRect(130, 118, 212, 300); g.font = F(22); g.fillStyle = C.red; g.fillText('ATT', cx, cy); g.fillStyle = C.amber; g.font = F(16); g.fillText(`ADIRS ALIGN ${Math.round(30 - (D.s.irsT[0] || 0))} s`, cx, cy + 30); }
    void H;
  }

  // vertical display strip under the ND (terrain under the track, aircraft at the left, FCU altitude line)
  vd(g, r, H) {
    if (H < 560) return;
    const y0 = 520, y1 = H - 8, x0 = 40, x1 = 500, alt = r.altitude || 0;
    g.strokeStyle = C.white; g.lineWidth = 1; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    const top = Math.max(5000, Math.ceil((Math.max(alt, this.ctl?.mcp?.alt ?? 0) + 3000) / 5000) * 5000);
    const yOf = (a) => y1 - (a / top) * (y1 - y0);
    const W = this.ctl?.world, P = this.fm.pos, hd = (r.heading || 0) * DEG, rng = (this.ctl?.ndRange?.[0] || 40) * 1852 / 2;
    if (W?.groundAt) {
      g.fillStyle = '#6a4a26'; g.beginPath(); g.moveTo(x0, y1);
      for (let i = 0; i <= 40; i++) { const d = (i / 40) * rng, h = W.groundAt(P[0] + Math.sin(hd) * d, P[2] - Math.cos(hd) * d)?.height ?? 0; g.lineTo(x0 + (i / 40) * (x1 - x0), yOf(h * 3.28084)); }
      g.lineTo(x1, y1); g.closePath(); g.fill();
    }
    g.strokeStyle = C.blue; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(x0, yOf(this.ctl?.mcp?.alt ?? 0)); g.lineTo(x1, yOf(this.ctl?.mcp?.alt ?? 0)); g.stroke(); g.setLineDash([]);
    const ay = yOf(alt);
    g.fillStyle = C.yellow; g.beginPath(); g.moveTo(x0 + 4, ay - 6); g.lineTo(x0 + 22, ay); g.lineTo(x0 + 4, ay + 6); g.closePath(); g.fill();
    g.strokeStyle = C.green; g.lineWidth = 2; g.beginPath(); g.moveTo(x0 + 22, ay); g.lineTo(x1, ay - ((r.vsi || 0) / 60) * (rng / Math.max(60, (r.gs || 200) * 0.514)) * ((y1 - y0) / top)); g.stroke();
  }

  // ---------------------------------------------------------------------------------------------- EWD
  ewd(g, r, H) {
    const D = this.ctl?.deck;
    if (!D) return;
    const lim = D.thrLimit(), limN1 = { TOGA: 100, FLX: 96, MCT: 96, CL: 89 }[lim] ?? 89;
    g.textAlign = 'center';
    // THR limit
    g.font = F(18); g.fillStyle = C.cyan; g.fillText(lim === 'MAN' || lim === 'IDLE' || lim === 'REV' ? 'CL' : lim, 448, 22);
    g.fillStyle = C.green; g.font = F(20); g.fillText(`${limN1.toFixed(1)}%`, 448, 44);
    const arc = (x, y, rad, f, red, on, txt, cmd) => {
      const a0 = Math.PI * 0.8, span = Math.PI * 1.25;
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rad, a0, a0 + span * red); g.stroke();
      g.strokeStyle = C.red; g.lineWidth = 3; g.beginPath(); g.arc(x, y, rad, a0 + span * red, a0 + span); g.stroke();
      if (!on) { g.fillStyle = C.amber; g.font = F(17); g.fillText('XX', x, y + 4); return; }
      const a = a0 + span * clamp(f, 0, 1.05);
      g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * (rad + 4), y + Math.sin(a) * (rad + 4)); g.stroke();
      if (cmd != null) { const ac = a0 + span * clamp(cmd, 0, 1); g.fillStyle = C.cyan; g.beginPath(); g.arc(x + Math.cos(ac) * (rad + 6), y + Math.sin(ac) * (rad + 6), 3.5, 0, 7); g.fill(); }
      g.fillStyle = C.green; g.font = F(20); g.fillText(txt, x + 8, y + 22);
    };
    for (let i = 0; i < 4; i++) {
      const x = 62 + i * 112, run = D.eng[i].run || D.eng[i].starting || D.n2(i) > 2;
      arc(x, 110, 40, D.n1(i) / 110, 0.92, run, D.n1(i).toFixed(1), D.lever() > 0 ? (D.lever() * 100) / 110 : null);
      arc(x, 220, 30, D.egt(i) / 1000, 0.9, run, String(Math.round(D.egt(i))));
      if (D.s.start[i] || D.eng[i].starting) { g.fillStyle = C.white; g.font = F(15); g.fillText('AVAIL'.slice(0, 0) + (D.eng[i].run ? '' : 'START'), x, 60); }
      if ((r.reverserPos?.[i < 2 ? 0 : 1] || 0) > 0.05 && (i === 1 || i === 2)) { g.fillStyle = (r.reverserPos?.[i < 2 ? 0 : 1] || 0) > 0.95 ? C.green : C.amber; g.font = F(16, 'bold '); g.fillText('REV', x, 82); }
    }
    g.fillStyle = C.cyan; g.font = F(17); g.fillText('THR %', 230, 150); g.fillText('EGT °C', 230, 258);
    // FOB
    const fob = (r.fuelTotalLbs || 0) * KG;
    g.textAlign = 'left'; g.fillStyle = C.white; g.font = F(18); g.fillText('FOB :', 12, 300);
    g.fillStyle = C.green; g.font = F(24); g.fillText(`${Math.round(fob / 100) * 100}`, 76, 300); g.fillStyle = C.cyan; g.font = F(16); g.fillText('KG', 176, 302);
    // slats / flaps
    const fm = this.fm, N = fm.spec.flapNotches, cf = this.ctl.flapIdx(), names = fm.spec.flapNames;
    const fl = clamp((fm.flap || 0), 0, 1), le = cf > 0 || fl > 0.005 ? 1 : 0;
    g.strokeStyle = C.white; g.lineWidth = 3;
    g.beginPath(); g.moveTo(330, 296); g.lineTo(390, 296); g.stroke();
    g.fillStyle = C.white; g.font = F(16); g.textAlign = 'center'; g.fillText('S', 300, 288); g.fillText('F', 420, 288);
    g.strokeStyle = C.green; g.lineWidth = 4;
    g.beginPath(); g.moveTo(330, 296); g.lineTo(330 - 26 * le, 296 + 12 * le); g.stroke();
    g.beginPath(); g.moveTo(390, 296); g.lineTo(390 + 40 * fl, 296 + 16 * fl); g.stroke();
    if (cf > 0 || fl > 0.005) { g.fillStyle = Math.abs(fl - N[cf]) > 0.01 ? C.cyan : C.green; g.font = F(20); g.fillText(names[cf] === '0' ? '' : names[cf], 360, 328); }
    // ECAM alerts / memos (lower area)
    g.strokeStyle = C.grey; g.lineWidth = 2; g.beginPath(); g.moveTo(8, 350); g.lineTo(504, 350); g.stroke();
    const cas = (D.cas(r) || []).slice(this.ctl.ewdClear || 0);
    g.textAlign = 'left'; g.font = F(18);
    cas.slice(0, Math.floor((H - 365) / 22)).forEach(([t, c], i) => { g.fillStyle = c === 'w' ? C.red : c === 'c' ? C.amber : c === 'b' ? C.cyan : C.green; g.fillText(t, 14, 372 + i * 22); });
  }

  // ---------------------------------------------------------------------------------------------- SD
  sd(g, r, H) {
    const ctl = this.ctl, D = ctl?.deck, page = ctl?.sdPage || 'eng';
    if (!D) return;
    g.textAlign = 'center';
    const title = { eng: 'ENGINE', apu: 'APU', bleed: 'BLEED', cond: 'COND', press: 'CAB PRESS', elec: 'ELEC AC', elecdc: 'ELEC DC', fuel: 'FUEL', hyd: 'HYD', fctl: 'F/CTL', wheel: 'WHEEL', door: 'DOOR' }[page] || page.toUpperCase();
    g.font = F(22); g.fillStyle = C.white; g.textAlign = 'left'; g.fillText(title, 14, 24);
    g.strokeStyle = C.white; g.lineWidth = 1.5; g.beginPath(); g.moveTo(14, 38); g.lineTo(14 + title.length * 12, 38); g.stroke();
    const fn = this['_sd_' + page];
    if (fn) fn.call(this, g, r, D, H); else this._sd_eng(g, r, D, H);
    // permanent data
    const y = H - 28, oat = Math.round(r.oat ?? 15), gw = (this.fm.spec.mass + (this.fm.massDelta || 0)) / 1000;
    g.strokeStyle = C.grey; g.beginPath(); g.moveTo(8, y - 22); g.lineTo(504, y - 22); g.stroke();
    g.font = F(17); g.textAlign = 'left';
    g.fillStyle = C.white; g.fillText('TAT', 12, y); g.fillStyle = C.green; g.fillText(`${oat + Math.round(((r.mach || 0) ** 2) * 40)} °C`, 50, y);
    g.fillStyle = C.white; g.fillText('SAT', 12, y + 20); g.fillStyle = C.green; g.fillText(`${oat} °C`, 50, y + 20);
    const t = this.ctl?.world?.time ?? 12, hh = Math.floor(((t % 24) + 24) % 24), mm = Math.floor((((t % 1) + 1) % 1) * 60);
    g.fillStyle = C.green; g.font = F(20); g.fillText(`${pad(hh, 2)} H ${pad(mm, 2)}`, 200, y + 10);
    g.fillStyle = C.white; g.font = F(17); g.fillText('GW', 360, y + 10); g.fillStyle = C.green; g.fillText(`${(gw * 1000).toFixed(0)} KG`, 395, y + 10);
  }
  _sd_eng(g, r, D) {
    g.textAlign = 'center';
    const rows = [['N2 %', (i) => D.n2(i).toFixed(1)], ['FF KG/H', (i) => String(Math.round(D.ff(i) * KG / 10) * 10)], ['OIL PSI', (i) => String(Math.round(D.oilP(i)))], ['VIB N1', (i) => (D.eng[i].run ? (0.3 + 0.1 * i).toFixed(1) : '0.0')]];
    rows.forEach(([lbl, f], k) => {
      const y = 90 + k * 70;
      g.fillStyle = C.cyan; g.font = F(16); g.fillText(lbl, 256, y - 26);
      for (let i = 0; i < 4; i++) { g.fillStyle = C.green; g.font = F(22); g.fillText(f(i), 66 + i * 126, y); }
    });
    g.fillStyle = C.white; g.font = F(17);
    for (let i = 0; i < 4; i++) {
      const st = D.s.start[i] || D.eng[i].starting;
      if (st) { g.fillStyle = C.green; g.fillText(D.n2(i) > 22 ? 'IGN A' : 'START VLV', 66 + i * 126, 380); }
      if (!D.s.master[i] && !D.eng[i].run) { g.fillStyle = C.amber; g.fillText('MASTER OFF', 66 + i * 126, 410); }
    }
    g.fillStyle = C.white; g.fillText(`ENG START: ${['CRANK', 'NORM', 'IGN START'][D.s.ign + 1]}`, 256, 460);
    g.fillText(`BLEED ${D.bleedAir() ? 'AVAIL' : 'NONE'}`, 256, 490);
  }
  _sd_apu(g, r, D) {
    const s = D.s;
    g.textAlign = 'center'; g.font = F(26);
    g.fillStyle = s.apu >= 1 ? C.green : s.apuStart ? C.white : C.grey; g.fillText(s.apu >= 1 ? 'AVAIL' : s.apuStart ? 'STARTING' : s.apuMaster ? 'MASTER ON' : 'OFF', 256, 80);
    const arc = (x, y, val, max, lbl, unit) => {
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 50, Math.PI * 0.8, Math.PI * 2.05); g.stroke();
      const a = Math.PI * 0.8 + Math.PI * 1.25 * clamp(val / max, 0, 1);
      g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 54, y + Math.sin(a) * 54); g.stroke();
      g.fillStyle = C.cyan; g.font = F(16); g.fillText(lbl, x, y + 36); g.fillStyle = C.green; g.font = F(22); g.fillText(`${Math.round(val)}${unit}`, x, y + 66);
    };
    arc(150, 200, s.apu * 100, 110, 'N %', '');
    arc(362, 200, 20 + s.apu * 480, 1000, 'EGT °C', '');
    g.font = F(18);
    g.fillStyle = C.white; g.fillText('APU GEN A / B', 150, 330); g.fillStyle = D.apuGen() ? C.green : C.grey; g.fillText(D.apuGen() ? '115 V  400 HZ' : '---', 150, 356);
    g.fillStyle = C.white; g.fillText('APU BLEED', 362, 330); g.fillStyle = s.apu >= 1 && s.apuBleed ? C.green : C.grey; g.fillText(s.apu >= 1 && s.apuBleed ? `${Math.round(38 * s.apu)} PSI` : 'XX', 362, 356);
  }
  _sd_bleed(g, r, D) {
    const s = D.s;
    g.textAlign = 'center'; g.font = F(17);
    g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(40, 220); g.lineTo(472, 220); g.stroke();
    for (let i = 0; i < 4; i++) {
      const x = 70 + i * 124, on = s.bleed[i] && D.eng[i].run;
      g.strokeStyle = on ? C.green : C.amber; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 220); g.lineTo(x, 330); g.stroke();
      g.strokeStyle = C.green; g.beginPath(); g.arc(x, 290, 12, 0, 7); g.stroke();
      if (on) { g.beginPath(); g.moveTo(x, 278); g.lineTo(x, 302); g.stroke(); } else { g.beginPath(); g.moveTo(x - 12, 290); g.lineTo(x + 12, 290); g.stroke(); }
      g.fillStyle = C.white; g.fillText(String(i + 1), x, 350); g.fillStyle = C.green; g.fillText(on ? '44 PSI' : 'XX', x, 372);
    }
    for (let k = 0; k < 2; k++) { const x = 150 + k * 212; g.fillStyle = s.pack[k] ? C.green : C.amber; g.fillText(`PACK ${k + 1} ${s.pack[k] ? 'ON' : 'OFF'}`, x, 130); g.strokeStyle = C.green; g.beginPath(); g.moveTo(x, 140); g.lineTo(x, 220); g.stroke(); }
    g.fillStyle = s.apu >= 1 && s.apuBleed ? C.green : C.white; g.fillText(`APU ${s.apu >= 1 && s.apuBleed ? 'BLEED ON' : 'BLEED'}`, 256, 250);
    g.fillStyle = s.wingAI ? C.green : C.white; g.fillText(`WING A.ICE ${s.wingAI ? 'ON' : 'OFF'}`, 256, 430);
  }
  _sd_cond(g, r, D) {
    g.textAlign = 'center'; g.font = F(18);
    const zones = ['CKPT', 'MAIN DK FWD', 'MAIN DK MID', 'MAIN DK AFT', 'UPPER DK FWD', 'UPPER DK AFT'];
    zones.forEach((z, i) => { const x = 90 + (i % 3) * 166, y = 120 + Math.floor(i / 3) * 140; g.strokeStyle = C.white; g.strokeRect(x - 70, y - 40, 140, 90); g.fillStyle = C.white; g.fillText(z, x, y - 20); g.fillStyle = C.green; g.font = F(24); g.fillText(`${22 + (i % 2)} °C`, x, y + 16); g.font = F(18); });
    g.fillStyle = D.s.hotair.every(Boolean) ? C.green : C.amber; g.fillText(`HOT AIR ${D.s.hotair.map((h) => (h ? 'ON' : 'OFF')).join(' / ')}`, 256, 430);
  }
  _sd_press(g, r) {
    const alt = r.altitude || 0, cab = Math.max(0, Math.min(alt, 8000) * 0.75), dp = Math.max(0, (14.7 * Math.exp(-cab / 27000) - 14.7 * Math.exp(-alt / 27000)));
    g.textAlign = 'center'; g.font = F(17);
    const box = (x, lbl, v, unit) => { g.fillStyle = C.white; g.fillText(lbl, x, 110); g.fillStyle = C.green; g.font = F(28); g.fillText(v, x, 150); g.fillStyle = C.cyan; g.font = F(16); g.fillText(unit, x, 178); g.font = F(17); };
    box(100, 'ΔP', dp.toFixed(1), 'PSI'); box(256, 'CAB V/S', String(Math.round((r.vsi || 0) * 0.3 / 50) * 50), 'FT/MIN'); box(412, 'CAB ALT', String(Math.round(cab / 50) * 50), 'FT');
    g.fillStyle = C.white; g.fillText('OUTFLOW VALVES 1 2 3 4', 256, 300); g.fillStyle = C.green; g.fillText('AUTO', 256, 326);
  }
  _sd_elec(g, r, D) {
    const s = D.s;
    g.textAlign = 'center'; g.font = F(16);
    for (let i = 0; i < 4; i++) {
      const x = 66 + i * 126, on = D.genOn(i);
      g.strokeStyle = on ? C.green : C.amber; g.lineWidth = 2; g.strokeRect(x - 46, 330, 92, 70);
      g.fillStyle = on ? C.white : C.amber; g.fillText(`GEN ${i + 1}`, x, 346);
      g.fillStyle = on ? C.green : C.amber; g.fillText(on ? '115 V' : s.el[`engine_${i + 1}`] ? 'XX' : 'OFF', x, 368); g.fillText(on ? '400 HZ' : '', x, 388);
      g.fillStyle = on || D.acPower() ? C.green : C.amber; g.fillText(`AC ${i + 1}`, x, 130);
      g.strokeStyle = on || D.acPower() ? C.green : C.amber; g.strokeRect(x - 40, 116, 80, 28);
      if (on) { g.strokeStyle = C.green; g.beginPath(); g.moveTo(x, 330); g.lineTo(x, 144); g.stroke(); }
    }
    g.fillStyle = D.apuGen() ? C.green : C.white; g.fillText(`APU GEN ${D.apuGen() ? 'A B ON' : s.apu >= 1 ? 'AVAIL' : '---'}`, 256, 230);
    g.fillStyle = D.extOn() ? C.green : D.extAvail() ? C.white : C.grey; g.fillText(`EXT PWR ${[1, 2, 3, 4].map((k) => (s.el[`external_${k}`] ? k : '-')).join(' ')} ${D.extOn() ? 'ON' : D.extAvail() ? 'AVAIL' : ''}`, 256, 262);
    g.fillStyle = s.el.bus_tie ? C.green : C.amber; g.fillText(`BUS TIE ${s.el.bus_tie ? 'AUTO' : 'OFF'}`, 256, 196);
    g.fillStyle = D.acPower() ? C.green : C.amber; g.fillText('AC ESS', 256, 80);
  }
  _sd_elecdc(g, r, D) {
    const s = D.s;
    g.textAlign = 'center'; g.font = F(17);
    const bats = [['BAT 1', 'batt_1'], ['ESS BAT', 'ess_bat'], ['APU BAT', 'apu_bat'], ['BAT 2', 'batt_2']];
    bats.forEach(([n, k], i) => { const x = 66 + i * 126, on = s.el[k]; g.strokeStyle = on ? C.green : C.amber; g.strokeRect(x - 50, 300, 100, 80); g.fillStyle = on ? C.white : C.amber; g.fillText(n, x, 318); g.fillStyle = on ? C.green : C.amber; g.fillText(on ? `${D.acPower() ? 28 : 25} V` : 'OFF', x, 344); g.fillText(on ? (D.acPower() ? '+12 A' : '-38 A') : '', x, 366); });
    for (const [x, n] of [[100, 'DC 1'], [256, 'DC ESS'], [412, 'DC 2']]) { const on = D.bat() || D.acPower(); g.strokeStyle = on ? C.green : C.amber; g.strokeRect(x - 50, 120, 100, 30); g.fillStyle = on ? C.green : C.amber; g.fillText(n, x, 136); }
    g.fillStyle = D.acPower() ? C.green : C.white; g.fillText(D.acPower() ? 'TR 1  TR 2  TR ESS  ON' : 'TR  OFF', 256, 220);
  }
  _sd_fuel(g, r, D) {
    const tot = (r.fuelTotalLbs || 0) * KG;
    // A380 tanks (capacity share): feed 1-4, inner, mid, outer (L / R), trim
    const T = [['OUTR', 0.03], ['FEED 1', 0.09], ['MID', 0.12], ['INR', 0.11], ['FEED 2', 0.1]], trim = 0.08;
    g.textAlign = 'center'; g.font = F(15);
    const draw = (x, y, n, q, w = 74) => { g.strokeStyle = C.white; g.strokeRect(x - w / 2, y - 26, w, 52); g.fillStyle = C.white; g.fillText(n, x, y - 12); g.fillStyle = C.green; g.font = F(18); g.fillText(String(Math.round(q / 100) * 100), x, y + 12); g.font = F(15); };
    const share = tot / (2 * T.reduce((a, b) => a + b[1], 0) + trim);
    T.forEach(([n, k], i) => { draw(50 + i * 52 + (i ? 0 : 0), 150 + (i % 2) * 64, n, share * k, 50); draw(462 - i * 52, 150 + (i % 2) * 64, n.replace('1', '4').replace('2', '3'), share * k, 50); });
    draw(256, 330, 'TRIM', share * trim, 90);
    g.fillStyle = C.white; g.font = F(18); g.fillText('FOB', 200, 420); g.fillStyle = C.green; g.font = F(24); g.fillText(`${Math.round(tot / 100) * 100} KG`, 300, 420);
    g.font = F(16);
    for (let i = 0; i < 4; i++) { const x = 70 + i * 124; g.fillStyle = D.s.feed[i] ? C.green : C.amber; g.fillText(`ENG ${i + 1} ${D.s.feed[i] ? '' : 'LO PR'}`, x, 70); g.fillStyle = C.green; g.fillText(`${Math.round(D.ff(i) * KG)} KG/H`, x, 92); }
    if (D.s.xfeed.some(Boolean)) { g.fillStyle = C.green; g.fillText(`X FEED ${D.s.xfeed.map((x, i) => (x ? i + 1 : '')).join(' ')} OPEN`, 256, 270); }
  }
  _sd_hyd(g, r, D) {
    const hp = D.hydPress();
    g.textAlign = 'center';
    ['GREEN', 'YELLOW'].forEach((n, k) => {
      const x = 140 + k * 232, p = hp[k], ok = p > 3000;
      g.font = F(24); g.fillStyle = ok ? C.green : C.amber; g.fillText(n, x, 80); g.fillText(String(Math.round(p / 50) * 50), x, 116);
      g.strokeStyle = ok ? C.green : C.amber; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 132); g.lineTo(x, 260); g.stroke();
      for (let j = 0; j < 2; j++) {
        const i = k * 2 + j, xx = x - 50 + j * 100, on = D.eng[i].run && !D.s.hydDisc[i] && (D.s.hyd[i][0] || D.s.hyd[i][1]);
        g.strokeStyle = on ? C.green : C.amber; g.strokeRect(xx - 30, 270, 60, 44); g.font = F(16); g.fillStyle = on ? C.green : C.amber;
        g.fillText(`ENG ${i + 1}`, xx, 330); g.fillText(D.s.hydDisc[i] ? 'DISC' : on ? 'A  B' : 'LO', xx, 292);
      }
    });
    g.font = F(17); g.fillStyle = C.white; g.fillText(`ELEC PUMPS ${D.acPower() && this.fm.onGround && !D.eng.some((e) => e.run) ? 'ON (GND)' : 'AUTO'}`, 256, 400);
  }
  _sd_fctl(g) {
    const s = this.fm.surf || {};
    g.textAlign = 'center'; g.font = F(16); g.fillStyle = C.white;
    const bar = (x, y, v, lbl, h = 80) => { g.strokeStyle = C.white; g.strokeRect(x - 6, y, 12, h); g.fillStyle = C.green; g.fillRect(x - 10, y + h / 2 - clamp(v, -1, 1) * h / 2 - 3, 20, 6); g.fillStyle = C.white; g.fillText(lbl, x, y + h + 18); };
    for (let k = 0; k < 3; k++) { bar(40 + k * 40, 80, -(s.aileron || 0), 'AIL'); bar(472 - k * 40, 80, s.aileron || 0, 'AIL'); }
    const sb = this.fm.speedbrakePos ?? this.fm.controls?.speedbrake ?? 0;
    for (let k = 0; k < 8; k++) { const x = 190 + k * 17, up = sb > 0.05 || (k >= 2 && (s.aileron || 0) < -0.2); g.fillStyle = up ? C.green : C.white; g.fillRect(x, up ? 70 : 90, 12, up ? 26 : 6); const xr = 322 - k * 17 + 120; const upr = sb > 0.05 || (k >= 2 && (s.aileron || 0) > 0.2); g.fillStyle = upr ? C.green : C.white; g.fillRect(xr, upr ? 70 : 90, 12, upr ? 26 : 6); }
    g.fillStyle = C.white; g.fillText('SPD BRK', 256, 120);
    for (let k = 0; k < 2; k++) { bar(150 + k * 50, 250, s.elevator || 0, 'ELEV'); bar(312 + k * 50, 250, s.elevator || 0, 'ELEV'); }
    bar(256, 200, -(s.rudder || 0), 'RUD', 50);
    g.fillStyle = C.cyan; g.fillText(`PITCH TRIM ${((this.fm.controls?.trim || 0) * 6).toFixed(1)}°`, 256, 400);
  }
  _sd_wheel(g, r, D) {
    const c = this.fm.controls, gp = clamp(this.fm.gearPos ?? 1, 0, 1);
    g.textAlign = 'center'; g.font = F(17);
    const gear = (x, y, n, wheels) => {
      const dn = gp > 0.99, up = gp < 0.01;
      g.fillStyle = dn ? C.green : up ? C.grey : C.amber; g.font = F(26); g.fillText(dn ? '▼▼' : up ? '' : '▽▽', x, y); g.font = F(15); g.fillStyle = C.white; g.fillText(n, x, y + 26);
      for (let k = 0; k < wheels; k++) { g.strokeStyle = C.white; g.strokeRect(x - wheels * 14 + k * 28, y + 40, 24, 30); g.fillStyle = C.green; g.fillText(String(Math.round(120 + (c.brake || 0) * 150)), x - wheels * 14 + k * 28 + 12, y + 56); }
    };
    gear(256, 70, 'NOSE', 0); gear(100, 200, 'WLG L', 2); gear(412, 200, 'WLG R', 2); gear(190, 330, 'BLG L', 3); gear(322, 330, 'BLG R', 3);
    g.font = F(18);
    g.fillStyle = c.parkingBrake ? C.amber : C.green; g.fillText(c.parkingBrake ? 'PARK BRK ON' : 'NORM BRK', 256, 150);
    g.fillStyle = C.green; g.fillText(`AUTO BRK ${D.abName()}`, 256, 175);
  }
  _sd_door(g) {
    g.textAlign = 'center'; g.font = F(17); g.fillStyle = C.white;
    g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.ellipse(256, 240, 70, 190, 0, 0, 7); g.stroke();
    for (let k = 0; k < 5; k++) for (const s of [-1, 1]) { g.fillStyle = C.green; g.fillRect(256 + s * 70 - 6, 110 + k * 60, 12, 24); }
    g.fillStyle = C.green; g.fillText('MAIN DK 1-5  UPPER DK 1-3  CARGO', 256, 460); g.fillText('ALL DOORS CLOSED', 256, 486);
  }

  // ---------------------------------------------------------------------------------------------- MFD (KCCU)
  mfdA(g, r, H, right) {
    const ctl = this.ctl, D = ctl?.deck, fm = this.fm, vs = fm.spec.vSpeeds || {};
    if (!right && ctl?.mfdPage === 'chkl') return this._ecl(g, r, H);
    // tab strip
    g.fillStyle = '#1b1f26'; g.fillRect(0, 0, 512, 40);
    g.font = F(17); g.textAlign = 'center';
    const tabs = right ? ['ACTIVE', 'POSITION', 'SEC', 'DATA'] : ['ACTIVE', 'POSITION', 'SEC INDEX', 'DATA'];
    tabs.forEach((t, i) => { g.fillStyle = i === 0 ? C.white : C.grey; g.fillText(t, 64 + i * 128, 20); });
    g.fillStyle = '#2a2f38'; g.fillRect(0, 44, 512, 34);
    g.fillStyle = C.white; g.textAlign = 'left'; g.font = F(19); g.fillText(right ? 'ACTIVE / PERF' : 'ACTIVE / F-PLN', 12, 62);
    g.font = F(18);
    if (!right) {
      const P = fm.pos, dest = ctl?.dest;
      const rows = [['FROM', 'PPOS', '', ''], ['TO', dest?.id ?? '----', dest ? `${Math.round(Math.hypot(dest.x - P[0], dest.z - P[2]) / 1852)} NM` : '', dest ? `BRG ${pad(((Math.atan2(dest.x - P[0], -(dest.z - P[2])) / DEG) + 360) % 360, 3)}` : '']];
      rows.forEach((row, i) => { const y = 110 + i * 40; g.fillStyle = C.white; g.fillText(row[0], 14, y); g.fillStyle = i ? C.green : C.white; g.fillText(row[1], 90, y); g.fillStyle = C.green; g.fillText(row[2], 260, y); g.fillText(row[3], 380, y); });
      g.fillStyle = C.cyan; g.fillText(`CRZ FL${Math.round((ctl?.mcp?.alt ?? 0) / 100)}`, 14, 220);
      g.fillStyle = C.white; g.fillText('LNAV: FCU HDG knob it (Shift+tık) → NAV', 14, 260);
      g.fillStyle = C.grey; g.fillText('C/L (ECP) → elektronik checklist', 14, 296);
      g.fillStyle = C.white; g.fillText(`FUEL ${Math.round(((r.fuelTotalLbs || 0) * KG) / 1000)} T   GW ${Math.round((fm.spec.mass + (fm.massDelta || 0)) / 1000)} T`, 14, 340);
    } else {
      const items = [['V1', vs.v1], ['VR', vs.vr], ['V2', vs.v2], ['VAPP', vs.vapp], ['VLS', vs.vref]];
      items.forEach(([n, v], i) => { const y = 110 + i * 38; g.fillStyle = C.white; g.fillText(n, 14, y); g.fillStyle = C.cyan; g.fillText(String(v ?? '---'), 90, y); });
      g.fillStyle = C.white; g.fillText(`FLAPS T.O  ${fm.spec.flapNames?.[2] ?? '2'}`, 220, 110);
      g.fillText(`THR RED / ACC  1500 / 1500`, 220, 148);
      g.fillText(`TRANS ALT  18000`, 220, 186);
      g.fillStyle = C.green; g.fillText(`A/THR ${D?.athrActive() ? 'ACTIVE' : ctl?.at?.arm ? 'ARMED' : 'OFF'}   THR ${D?.thrLimit() ?? ''}`, 14, 320);
      g.fillText(`AUTO BRK ${D?.abName() ?? ''}`, 14, 356);
    }
  }
  _ecl(g, r, H) {
    const e = this.ctl?.ecl?.();
    g.fillStyle = '#1b1f26'; g.fillRect(0, 0, 512, 40);
    g.font = F(19); g.textAlign = 'left'; g.fillStyle = C.white; g.fillText(`C/L  ${e?.name ?? ''}`, 12, 20);
    g.font = F(17);
    (e?.items || []).slice(0, Math.floor((H - 60) / 28)).forEach(([a, b, ok], i) => {
      const y = 64 + i * 28;
      g.fillStyle = ok ? C.green : C.white; g.fillText(`${ok ? '✓ ' : '□ '}${a}`, 12, y);
      g.textAlign = 'right'; g.fillText(String(b), 500, y); g.textAlign = 'left';
    });
  }

  // ---------------------------------------------------------------------------------------------- ISIS / clock / FCU
  isis(g, r, H) {
    const { pitch, bank } = this._att(r), cx = 256, cy = H / 2;
    g.save(); g.beginPath(); g.rect(110, 40, 292, H - 80); g.clip();
    g.translate(cx, cy); g.rotate(-bank * DEG);
    g.fillStyle = C.sky; g.fillRect(-500, -1000 + pitch * 9, 1000, 1000); g.fillStyle = C.gnd; g.fillRect(-500, pitch * 9, 1000, 1000);
    g.strokeStyle = C.white; g.lineWidth = 3; g.beginPath(); g.moveTo(-500, pitch * 9); g.lineTo(500, pitch * 9); g.stroke();
    for (const p of [-20, -10, 10, 20]) { const y = (pitch - p) * 9; g.beginPath(); g.moveTo(-40, y); g.lineTo(40, y); g.stroke(); }
    g.restore();
    g.fillStyle = C.yellow; g.fillRect(cx - 90, cy - 4, 60, 8); g.fillRect(cx + 30, cy - 4, 60, 8); g.fillRect(cx - 6, cy - 6, 12, 12);
    g.fillStyle = '#000'; g.fillRect(0, 0, 105, H); g.fillRect(407, 0, 105, H);
    g.font = F(40); g.textAlign = 'center'; g.fillStyle = C.white;
    g.fillText(String(Math.round(r.ias || 0)), 52, cy); g.fillText(String(Math.round((r.altitude || 0) / 10) * 10), 460, cy);
    g.font = F(26); g.fillStyle = C.cyan; g.fillText(`${(this.sys.state.altimeter?.baro ?? 29.92).toFixed(2)}`, 460, H - 30);
  }
  clock(g, r, H) {
    const t = this.ctl?.world?.time ?? 12, hh = Math.floor(((t % 24) + 24) % 24), mm = Math.floor((((t % 1) + 1) % 1) * 60), ss = Math.floor((((t * 3600) % 60) + 60) % 60);
    g.textAlign = 'center'; g.fillStyle = C.green; g.font = F(120); g.fillText(`${pad(hh, 2)}:${pad(mm, 2)}`, 256, H * 0.42); g.font = F(70); g.fillText(pad(ss, 2), 256, H * 0.8);
  }
  // FCU LCD windows: SPD/MACH · HDG/TRK · ALT · V/S-FPA (dashes + dot when managed), amber-orange like the real LCDs
  fcuWin(g, n, H) {
    const ctl = this.ctl, D = ctl?.deck, m = ctl?.mcp;
    if (!m || !D) return;
    const f = D.s.fcu;
    g.fillStyle = '#ff9a2e'; g.textAlign = 'center';
    const lab = (t, x) => { g.font = `${Math.round(H * 0.3)}px Arial`; g.fillText(t, x, H * 0.2); };
    g.font = `bold ${Math.round(H * 0.62)}px "Courier New", monospace`;
    const y = H * 0.66;
    if (n === 'fcuSpd') { lab(m.mach ? 'MACH' : 'SPD', 256); g.font = `bold ${Math.round(H * 0.62)}px "Courier New", monospace`; g.fillText(f.spdMan ? (m.mach ? `.${pad(m.spd / 0.6, 3).slice(0, 2)}` : pad(m.spd, 3)) : '---•', 256, y); }
    else if (n === 'fcuHdg') { lab(f.trkFpa ? 'TRK' : 'HDG', 256); g.font = `bold ${Math.round(H * 0.62)}px "Courier New", monospace`; g.fillText(ctl.lnav ? '---•' : pad(m.hdg, 3), 256, y); }
    else if (n === 'fcuAlt') { lab('ALT', 256); g.font = `bold ${Math.round(H * 0.62)}px "Courier New", monospace`; g.fillText(pad(m.alt, 5), 256, y); }
    else if (n === 'fcuVs') { lab(f.trkFpa ? 'FPA' : 'V/S', 256); g.font = `bold ${Math.round(H * 0.62)}px "Courier New", monospace`; g.fillText(ctl.vsMode ? `${m.vs >= 0 ? '+' : '-'}${pad(Math.abs(m.vs) / 100, 2)}oo` : '-----', 256, y); }
  }
}
