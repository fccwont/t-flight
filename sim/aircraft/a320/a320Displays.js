// Airbus A320 glass cockpit: live canvases on the FlightGear A320 display faces (a320Cockpit.js layout).
// Airbus EIS look: PFD (FMA 5 columns, speed tape with the speed trend, VLS / VMAX bands, target speed (magenta
// selected / cyan managed), attitude with the FD bars, altitude tape with the FCU altitude, V/S scale, heading tape,
// ILS scales with LS), ND (ARC / NAV rose, airports, navaids, runways, route to the destination, ILS course, wind),
// E/WD (N1 dials with the thrust lever / limit marks, EGT dials, N2, FF, FOB, flap / slat indication, the warning /
// caution / memo area), SD (ECAM pages ENG, BLEED, ELEC, HYD, FUEL, APU, DOOR, WHEEL, F/CTL, CRUISE, STS + the
// permanent TAT / SAT / time / GW strip), ISIS (standby attitude / speed / altitude), MCDU (MCDU MENU, INIT, PERF,
// PROG, F-PLN, RAD NAV, DATA pages, scratchpad), FCU windows (SPD / HDG / ALT / V/S with the managed dots).
// Screens without power are black; on the battery alone only PFD 1, E/WD, MCDU 1 and the ISIS (a320Deck.duOn).
import { B737Displays } from '../b737/b737Displays.js';
import { ND_MODES } from './a320Deck.js';

const DEG = Math.PI / 180;
const NM = 1852;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const pad = (n, w) => String(Math.round(n)).padStart(w, '0');
const C = { sky: '#2a7ed2', gnd: '#8b5a2b', white: '#f4f4f4', green: '#3cf05a', cyan: '#33dcff', magenta: '#ff5cff', amber: '#ffb11c', red: '#ff3434', yellow: '#ffe838', grey: '#767c84', tape: '#5c6168', dark: '#24272b' };
const KG = 0.45359237;
const F = (g, px, w = '') => { g.font = `${w}${px}px "Arial Narrow", Arial, sans-serif`; };

export class A320Displays extends B737Displays {
  update(dt, r, inside) {
    if (!inside || !r) return;
    this.t += dt;
    this.frame++;
    const powered = !!r.powered, ctl = this.ctl;
    // PFDs + FCU every other frame (fast-changing), the rest round-robin
    const fast = ['pfdL', 'pfdR', 'fcu'];
    const n0 = fast[this.frame % 3];
    if (this.screens[n0]) this._draw(n0, this.screens[n0], r, powered && (ctl?.duOn?.(n0) ?? true));
    const names = this._rr || (this._rr = Object.keys(this.screens).filter((n) => !fast.includes(n)));
    const n = names[this.frame % names.length];
    this._draw(n, this.screens[n], r, powered && (ctl?.duOn?.(n) ?? true));
  }

  _draw(n, S, r, powered) {
    const g = S.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (n === 'fcu') {
      g.clearRect(0, 0, S.w, S.h);
      const m = S.mesh.material;
      if (!m.transparent) { m.transparent = true; m.depthWrite = false; m.needsUpdate = true; S.mesh.renderOrder = 3; }
    } else { g.fillStyle = '#000'; g.fillRect(0, 0, S.w, S.h); }
    if (powered) {
      g.save();
      if (n === 'fcu') this.fcu(g, S);
      else {
        g.scale(S.w / 512, S.w / 512);
        const H = S.h * (512 / S.w);
        g.textBaseline = 'middle';
        if (n.startsWith('pfd')) this.pfdA(g, r, n === 'pfdR');
        else if (n.startsWith('nd')) this.ndA(g, r, n === 'ndR');
        else if (n === 'ewd') this.ewd(g, r);
        else if (n === 'sd') this.sd(g, r);
        else if (n === 'isis') this.isis(g, r);
        else if (n.startsWith('mcdu')) this.mcduPage(g, r, n === 'mcduR' ? 1 : 0, H);
      }
      g.restore();
    }
    S.tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------- PFD
  pfdA(g, r, fo) {
    const ctl = this.ctl, fma = ctl.fmaA(), v = this.fm.spec.vSpeeds || {};
    const pitch = r.pitch || 0, bank = r.bank || 0, cx = 236, cy = 258, ppd = 7.4;
    // attitude
    g.save();
    g.beginPath(); g.moveTo(150, 120); g.lineTo(322, 120); g.lineTo(334, 145); g.lineTo(334, 372); g.lineTo(322, 396); g.lineTo(150, 396); g.lineTo(138, 372); g.lineTo(138, 145); g.closePath(); g.clip();
    g.translate(cx, cy); g.rotate(-bank * DEG);
    g.fillStyle = C.sky; g.fillRect(-400, -900 + pitch * ppd, 800, 900);
    g.fillStyle = C.gnd; g.fillRect(-400, pitch * ppd, 800, 900);
    g.strokeStyle = C.white; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-400, pitch * ppd); g.lineTo(400, pitch * ppd); g.stroke();
    F(g, 15); g.fillStyle = C.white; g.textAlign = 'center';
    for (let p = -30; p <= 30; p += 2.5) {
      if (!p) continue;
      const y = (pitch - p) * ppd, w = p % 10 === 0 ? 64 : p % 5 === 0 ? 36 : 16;
      if (Math.abs(y) > 112) continue;
      g.beginPath(); g.moveTo(-w / 2, y); g.lineTo(w / 2, y); g.stroke();
      if (p % 10 === 0) { g.fillText(Math.abs(p), -w / 2 - 15, y); g.fillText(Math.abs(p), w / 2 + 15, y); }
    }
    g.restore();
    // bank scale (Airbus: white arc ticks, yellow index)
    g.save(); g.translate(cx, cy);
    g.strokeStyle = C.white; g.lineWidth = 2;
    for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const l = a === 0 ? 0 : Math.abs(a) % 30 === 0 || Math.abs(a) === 45 ? 14 : 8; g.save(); g.rotate(a * DEG); g.beginPath(); g.moveTo(0, -124); g.lineTo(0, -124 - l); g.stroke(); g.restore(); }
    g.fillStyle = C.yellow; g.beginPath(); g.moveTo(0, -124); g.lineTo(-8, -138); g.lineTo(8, -138); g.closePath(); g.fill();
    g.rotate(-bank * DEG);
    g.fillStyle = C.yellow; g.beginPath(); g.moveTo(0, -122); g.lineTo(-9, -108); g.lineTo(9, -108); g.closePath(); g.fill();
    g.fillRect(-9 + clamp(r.slip || 0, -1, 1) * 16, -104, 18, 5);
    g.restore();
    // flight director (green bars)
    if (ctl.fd[fo ? 1 : 0] && (this.sys.ap.on || !this.fm.onGround || fma.vert === 'SRS')) {
      const fd = ctl.fdCmd || { pitch: 0, roll: 0 };
      g.strokeStyle = C.green; g.lineWidth = 3;
      const py = cy + clamp(fma.vert === 'SRS' ? (15 - pitch) * 0.5 : fd.pitch, -8, 8) * ppd;
      g.beginPath(); g.moveTo(cx - 70, py); g.lineTo(cx + 70, py);
      const rx = cx + clamp(fd.roll, -12, 12) * 4.5; g.moveTo(rx, cy - 70); g.lineTo(rx, cy + 70); g.stroke();
    }
    // aircraft symbol (yellow, black outline)
    g.lineWidth = 2; g.strokeStyle = '#000'; g.fillStyle = C.yellow;
    for (const s of [-1, 1]) { g.beginPath(); g.rect(cx + s * 34 - (s > 0 ? 0 : 50), cy - 4, 50, 8); g.fill(); g.stroke(); g.beginPath(); g.rect(cx + s * 34 - (s > 0 ? 0 : 8), cy - 4, 8, 18); g.fill(); g.stroke(); }
    g.beginPath(); g.rect(cx - 5, cy - 5, 10, 10); g.fill(); g.stroke();
    // speed tape
    const ias = r.ias || 0, spdY = (s) => cy - (s - ias) * 3.6;
    g.save(); g.beginPath(); g.rect(30, 120, 72, 276); g.clip();
    g.fillStyle = C.tape; g.fillRect(30, 120, 72, 276);
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; F(g, 19); g.textAlign = 'right';
    for (let s = Math.floor((ias - 45) / 10) * 10; s < ias + 45; s += 10) { if (s < 30) continue; const y = spdY(s); g.beginPath(); g.moveTo(90, y); g.lineTo(102, y); g.stroke(); if (s % 20 === 0) g.fillText(String(s), 86, y); }
    // VMAX (red / black barber pole) and VLS (amber strip) / alpha prot
    const fi = ctl.flapIdx(), vmax = fi === 0 ? v.vmo || 350 : [350, 230, 215, 200, 185, 177][fi];
    for (let s = vmax; s < ias + 50; s += 6) { const y = spdY(s); g.fillStyle = Math.round((s - vmax) / 6) % 2 ? '#000' : C.red; g.fillRect(96, y - 6, 6, 6); }
    if (!this.fm.onGround) { const vls = fi >= 5 ? v.vref - 5 : fi >= 3 ? v.vref + 5 : fi >= 1 ? v.vref + 25 : v.vref + 60; g.fillStyle = C.amber; g.fillRect(98, spdY(vls), 4, Math.max(0, spdY(vls - 25) - spdY(vls))); g.fillStyle = C.amber; for (let s = vls - 12; s > ias - 50; s -= 6) { const y = spdY(s); g.fillRect(96, y, 6, 3); } }
    // speed trend (yellow arrow, 10 s)
    const acc = this._acc = (this._acc ?? 0) * 0.9 + 0.1 * ((ias - (this._ias0 ?? ias)) / Math.max(0.02, this._dtP || 0.05)); this._ias0 = ias;
    if (Math.abs(acc * 10) > 2) { const y2 = spdY(ias + acc * 10); g.strokeStyle = C.yellow; g.lineWidth = 2; g.beginPath(); g.moveTo(104, cy); g.lineTo(104, y2); g.moveTo(98, y2 + (acc > 0 ? 8 : -8)); g.lineTo(104, y2); g.lineTo(110, y2 + (acc > 0 ? 8 : -8)); g.stroke(); }
    // target speed: magenta (selected) / cyan (managed) triangle
    const tgt = ctl.spdTarget(), ty = spdY(tgt), managed = ctl.fcu.spdManaged;
    g.fillStyle = managed ? C.magenta : C.cyan; g.strokeStyle = g.fillStyle;
    if (ty > 120 && ty < 396) { g.beginPath(); g.moveTo(98, ty); g.lineTo(112, ty - 8); g.lineTo(112, ty + 8); g.closePath(); g.lineWidth = 2; g.stroke(); }
    // V1 / VR / F / S markers on the ground / with flaps
    if (this.fm.onGround) { g.fillStyle = C.cyan; F(g, 16); g.textAlign = 'left'; const y1 = spdY(v.v1); if (y1 > 120 && y1 < 396) g.fillText('1', 104, y1); const yr = spdY(v.vr); if (yr > 120 && yr < 396) { g.beginPath(); g.arc(108, yr, 4, 0, 7); g.fill(); } }
    g.restore();
    g.strokeStyle = C.yellow; g.lineWidth = 3; g.beginPath(); g.moveTo(22, cy); g.lineTo(98, cy); g.moveTo(98, cy); g.lineTo(112, cy - 6); g.moveTo(98, cy); g.lineTo(112, cy + 6); g.stroke();
    if (ty <= 120 || ty >= 396) { F(g, 18); g.fillStyle = managed ? C.magenta : C.cyan; g.textAlign = 'center'; g.fillText(String(Math.round(tgt)), 66, ty <= 120 ? 108 : 410); }
    // mach below the speed tape
    if ((r.mach || 0) > 0.5) { F(g, 19); g.fillStyle = C.green; g.textAlign = 'center'; g.fillText(`.${pad((r.mach || 0) * 1000, 3)}`, 66, 430); }
    // altitude tape
    const alt = r.altitude || 0, altY = (a) => cy - (a - alt) * 0.62;
    g.save(); g.beginPath(); g.rect(370, 120, 62, 276); g.clip();
    g.fillStyle = C.tape; g.fillRect(370, 120, 62, 276);
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; F(g, 17); g.textAlign = 'left';
    for (let a = Math.floor((alt - 260) / 100) * 100; a < alt + 260; a += 100) { const y = altY(a); g.beginPath(); g.moveTo(370, y); g.lineTo(380, y); g.stroke(); if (a % 500 === 0) g.fillText(pad(Math.max(0, a) / 100, 3), 384, y); }
    // ground (radio altitude) ribbon
    if ((r.agl ?? 9999) < 600) { const gy = altY(alt - r.agl); g.fillStyle = C.red; g.fillRect(426, gy, 6, 400); }
    const ay = altY(ctl.fcu.alt);
    g.strokeStyle = C.cyan; g.lineWidth = 2; if (ay > 120 && ay < 396) { g.strokeRect(371, ay - 10, 10, 20); }
    g.restore();
    F(g, 19); g.fillStyle = C.cyan; g.textAlign = 'center';
    if (ay <= 120 || ay >= 396) g.fillText(String(ctl.fcu.alt), 404, ay <= 120 ? 108 : 410);
    // altitude window (yellow box, green digits, drum)
    g.fillStyle = '#000'; g.strokeStyle = C.yellow; g.lineWidth = 2; g.fillRect(368, cy - 16, 72, 32); g.strokeRect(368, cy - 16, 72, 32);
    F(g, 24); g.fillStyle = C.green; g.textAlign = 'right'; g.fillText(String(Math.floor(Math.max(0, alt) / 100)), 412, cy + 1);
    F(g, 18); g.textAlign = 'left'; g.fillText(pad(Math.round(Math.abs(alt) % 100 / 20) * 20 % 100, 2), 413, cy + 1);
    // baro
    const baro = this.sys.state.altimeter?.baro ?? 29.92;
    F(g, 18); g.textAlign = 'center';
    if (Math.abs(baro - 29.92) < 0.005) { g.fillStyle = C.cyan; g.strokeStyle = C.yellow; g.strokeRect(382, 422, 48, 22); g.fillText('STD', 406, 434); }
    else { g.fillStyle = C.white; g.fillText('QNH', 382, 434); g.fillStyle = C.cyan; g.fillText(String(Math.round(baro * 33.8639)), 424, 434); }
    // V/S scale
    const vs = r.vsi || 0, vy = (f) => cy - Math.sign(f) * Math.min(1, Math.sqrt(Math.abs(f) / 6000)) * 112;
    g.fillStyle = C.dark; g.beginPath(); g.moveTo(446, 146); g.lineTo(470, 160); g.lineTo(470, 356); g.lineTo(446, 370); g.closePath(); g.fill();
    g.strokeStyle = C.white; g.lineWidth = 1.5; F(g, 13); g.fillStyle = C.white; g.textAlign = 'left';
    for (const f of [-6000, -2000, -1000, -500, 0, 500, 1000, 2000, 6000]) { const y = vy(f); g.beginPath(); g.moveTo(450, y); g.lineTo(456, y); g.stroke(); if (Math.abs(f) >= 1000 && Math.abs(f) !== 6000) g.fillText(String(Math.abs(f) / 1000), 458, y); }
    g.strokeStyle = Math.abs(vs) > 6000 ? C.amber : C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(490, cy); g.lineTo(452, vy(vs)); g.stroke();
    if (Math.abs(vs) > 200) { F(g, 15); g.fillStyle = C.green; g.textAlign = 'center'; g.fillText(pad(Math.abs(vs) / 100, 2), 466, vs > 0 ? 136 : 382); }
    // heading tape
    const hdg = r.heading || 0;
    g.save(); g.beginPath(); g.rect(150, 448, 172, 40); g.clip();
    g.fillStyle = C.tape; g.fillRect(150, 448, 172, 40);
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; F(g, 17); g.textAlign = 'center';
    for (let a = Math.floor((hdg - 25) / 5) * 5; a < hdg + 25; a += 5) { const x = cx + wrap180(a - hdg) * 7.2; g.beginPath(); g.moveTo(x, 448); g.lineTo(x, a % 10 ? 454 : 460); g.stroke(); if (a % 10 === 0) g.fillText(String(((a + 360) % 360) / 10), x, 474); }
    if (!ctl.fcu.hdgManaged) { const x = cx + wrap180(ctl.fcu.hdg - hdg) * 7.2; g.fillStyle = C.cyan; g.beginPath(); g.moveTo(x, 448); g.lineTo(x - 7, 438 + 10); g.lineTo(x + 7, 448); g.closePath(); g.fill(); g.fillRect(x - 2, 448, 4, 10); }
    g.restore();
    g.strokeStyle = C.yellow; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, 440); g.lineTo(cx, 462); g.stroke();
    // ILS (LS) scales
    const nav = r.nav1;
    if (nav?.valid && nav.isLoc && (ctl.deck?.s.ls[fo ? 1 : 0] || ctl.fcu.appr)) {
      g.strokeStyle = C.white; g.lineWidth = 2;
      for (let i = -2; i <= 2; i++) if (i) { g.beginPath(); g.arc(cx + i * 34, 410, 4, 0, 7); g.stroke(); g.beginPath(); g.arc(350, cy + i * 34, 4, 0, 7); g.stroke(); }
      g.fillStyle = C.magenta; const lx = cx + clamp(nav.cdi, -1, 1) * 68;
      g.beginPath(); g.moveTo(lx - 10, 410); g.lineTo(lx, 404); g.lineTo(lx + 10, 410); g.lineTo(lx, 416); g.closePath(); g.fill();
      if (nav.gsValid) { const gy = cy - clamp(nav.gs, -1, 1) * 68; g.beginPath(); g.moveTo(350, gy - 10); g.lineTo(356, gy); g.lineTo(350, gy + 10); g.lineTo(344, gy); g.closePath(); g.fill(); }
      F(g, 16); g.textAlign = 'left'; g.fillStyle = C.magenta; g.fillText(nav.ident || 'ILS', 8, 456); g.fillText((nav.freq || 0).toFixed(2), 8, 474);
      if (nav.distance != null) g.fillText(`${(nav.distance / NM).toFixed(1)}NM`, 8, 492);
    }
    // radio altitude
    if ((r.agl ?? 9999) < 2500 && !this.fm.onGround) { F(g, 24, 'bold '); g.fillStyle = (r.agl || 0) < 400 ? C.amber : C.green; g.textAlign = 'center'; g.fillText(String(Math.round(r.agl / 10) * 10), cx, 372); }
    // FMA
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 76);
    g.strokeStyle = C.white; g.lineWidth = 1.5; g.beginPath(); for (const x of [100, 200, 300, 400]) { g.moveTo(x, 4); g.lineTo(x, 70); } g.stroke();
    const col = (i, txt, c = C.green, row = 0, box = false) => {
      if (!txt) return;
      F(g, row ? 16 : 18); g.fillStyle = c; g.textAlign = 'center'; const x = 50 + i * 100, y = 18 + row * 24;
      g.fillText(txt, x, y);
      if (box) { const w = Math.min(96, g.measureText(txt).width + 8); g.strokeStyle = C.white; g.strokeRect(x - w / 2, y - 11, w, 22); }
    };
    col(0, fma.thr, fma.thrBox ? C.white : C.green, 0, fma.thrBox);
    if (fma.thrBox && /TOGA|FLX/.test(fma.thr) && !this.fm.onGround) col(0, '', C.white);
    col(1, fma.vert); col(1, fma.armV, C.cyan, 1);
    col(2, fma.lat); col(2, fma.armL, C.cyan, 1);
    col(3, fma.app, C.white);
    col(4, fma.eng[0], C.white); col(4, fma.eng[1], C.white, 1); col(4, fma.eng[2], fma.athrActive ? C.white : C.cyan, 2);
    // warnings
    if (r.stickShaker || r.stallWarning) { F(g, 22, 'bold '); g.fillStyle = C.red; g.textAlign = 'center'; g.fillText('STALL', cx, 190); }
    if (r.overspeed) { F(g, 20, 'bold '); g.fillStyle = C.red; g.textAlign = 'center'; g.fillText('OVERSPEED', cx, 310); }
    this._dtP = 0.05;
  }

  // ---------------------------------------------------------------------------------------------- ND (ARC / ROSE)
  ndA(g, r, fo) {
    const ctl = this.ctl, fm = this.fm, world = this.world, k = fo ? 1 : 0;
    const mode = ND_MODES[ctl.ndMode[k]] || 'ARC', arc = mode === 'ARC';
    const hdg = r.heading || 0, trk = r.track ?? hdg;
    const range = (ctl.ndRange[k] || 20) * NM;
    const ox = 256, oy = arc ? 420 : 262, R = arc ? 330 : 200, sc = R / range;
    // header: GS / TAS / wind (Airbus: white labels, green values)
    F(g, 17); g.textAlign = 'left'; g.fillStyle = C.white; g.fillText('GS', 8, 16); g.fillStyle = C.green; g.fillText(String(Math.round(r.gs || 0)), 34, 16);
    g.fillStyle = C.white; g.fillText('TAS', 78, 16); g.fillStyle = C.green; g.fillText(String(Math.round(r.tas || 0)), 112, 16);
    const w = world?.wind;
    if (w?.speedKt != null && !fm.onGround) { g.fillStyle = C.green; g.fillText(`${pad(w.dirDeg || 0, 3)}/${Math.round(w.speedKt)}`, 8, 38); }
    const P = fm.pos, rot = -hdg * DEG;
    const toScr = (x, z) => { const dx = x - P[0], dz = z - P[2]; return [ox + (dx * Math.cos(rot) - dz * Math.sin(rot)) * sc, oy + (dx * Math.sin(rot) + dz * Math.cos(rot)) * sc]; };
    g.save(); g.beginPath(); g.arc(ox, oy, R + 2, 0, 7); g.clip();
    const B = ctl.deck?.s.efisBtn[k] || {};
    for (const a of world?.airports || []) {
      const [sx, sy] = toScr(a.x, a.z);
      if (Math.hypot(sx - ox, sy - oy) > R + 40) continue;
      for (let ri = 0; ri < (a.runways || []).length; ri++) {
        const p0 = world.runwayStart?.(a, ri, 0, 0)?.pos, p1 = world.runwayStart?.(a, ri, 1, 0)?.pos;
        if (!p0 || !p1) continue;
        const [x0, y0] = toScr(p0[0], p0[2]), [x1, y1] = toScr(p1[0], p1[2]);
        g.strokeStyle = C.white; g.lineWidth = Math.max(2, 45 * sc); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
      if (B.arpt || range <= 40 * NM) { g.strokeStyle = C.magenta; g.lineWidth = 2; g.beginPath(); g.moveTo(sx - 7, sy); g.lineTo(sx + 7, sy); g.moveTo(sx, sy - 7); g.lineTo(sx, sy + 7); g.stroke(); g.fillStyle = C.magenta; F(g, 15); g.textAlign = 'left'; g.fillText(a.id, sx + 10, sy + 10); }
    }
    for (const n of world?.navaids || []) {
      if (n.type === 'ILS' || !(B.vord || B.ndb || range <= 40 * NM)) continue;
      const [sx, sy] = toScr(n.x, n.z);
      if (Math.hypot(sx - ox, sy - oy) > R + 20) continue;
      g.strokeStyle = C.magenta; g.lineWidth = 2; g.beginPath(); g.moveTo(sx, sy - 8); g.lineTo(sx, sy + 8); g.moveTo(sx - 8, sy); g.lineTo(sx + 8, sy); g.stroke();
      g.fillStyle = C.magenta; F(g, 14); g.textAlign = 'left'; g.fillText(n.id, sx + 10, sy - 8);
    }
    const nav = r.nav1;
    if (nav?.valid && nav.isLoc) {
      const ils = (world?.navaids || []).find((n) => n.type === 'ILS' && Math.abs((n.freq || 0) - (nav.freq || 0)) < 0.01);
      const th = ils?.threshold || (ils && [ils.x, 0, ils.z]);
      if (th) { const c = (ils.course || 0) * DEG, [x0, y0] = toScr(th[0], th[2]), [x1, y1] = toScr(th[0] - Math.sin(c) * 20 * NM, th[2] + Math.cos(c) * 20 * NM); g.strokeStyle = C.cyan; g.setLineDash([12, 8]); g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); }
    }
    const dest = ctl.dest;
    if (dest) {
      const [sx, sy] = toScr(dest.x, dest.z);
      g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(ox, oy); g.lineTo(sx, sy); g.stroke();
      g.fillStyle = C.white; F(g, 16); g.textAlign = 'left'; g.fillText(dest.id, sx + 10, sy - 10);
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(sx, sy - 9); g.lineTo(sx + 6, sy); g.lineTo(sx, sy + 9); g.lineTo(sx - 6, sy); g.closePath(); g.stroke();
    }
    g.restore();
    // compass rose
    g.save(); g.translate(ox, oy);
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; F(g, 19); g.textAlign = 'center';
    const lim = arc ? 0.87 : Math.PI;
    g.beginPath(); g.arc(0, 0, R, -Math.PI / 2 - lim, -Math.PI / 2 + lim); g.stroke();
    for (let a = 0; a < 360; a += 5) {
      const ang = wrap180(a - hdg) * DEG;
      if (Math.abs(ang) > lim) continue;
      g.save(); g.rotate(ang); g.beginPath(); g.moveTo(0, -R); g.lineTo(0, a % 10 ? -R + 8 : -R + 15); g.stroke();
      if (a % 30 === 0) g.fillText(String(a / 10), 0, -R + 30);
      g.restore();
    }
    g.setLineDash([4, 8]); g.beginPath(); g.arc(0, 0, R / 2, -Math.PI / 2 - lim, -Math.PI / 2 + lim); g.stroke(); g.setLineDash([]);
    F(g, 15); g.fillStyle = C.cyan; g.fillText(String(Math.round(range / NM / 2)), -R / 2 * Math.sin(0.87) - 14, -R / 2 * Math.cos(0.87));
    // track diamond (green), selected heading (cyan), aircraft (yellow)
    g.save(); g.rotate(wrap180(trk - hdg) * DEG); g.strokeStyle = C.green; g.beginPath(); g.moveTo(0, -R - 2); g.lineTo(-6, -R - 10); g.lineTo(0, -R - 18); g.lineTo(6, -R - 10); g.closePath(); g.stroke(); g.restore();
    if (!ctl.fcu.hdgManaged) { g.save(); g.rotate(wrap180(ctl.fcu.hdg - hdg) * DEG); g.fillStyle = C.cyan; g.beginPath(); g.moveTo(0, -R); g.lineTo(-7, -R - 12); g.lineTo(7, -R - 12); g.closePath(); g.fill(); g.restore(); }
    g.strokeStyle = C.yellow; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, -16); g.lineTo(0, 24); g.moveTo(-18, 0); g.lineTo(18, 0); g.moveTo(-8, 20); g.lineTo(8, 20); g.stroke();
    g.restore();
    // lubber line
    g.strokeStyle = C.yellow; g.lineWidth = 3; g.beginPath(); g.moveTo(ox, oy - R - 24); g.lineTo(ox, oy - R + 2); g.stroke();
    // destination / ILS info (top right)
    F(g, 17); g.textAlign = 'right';
    if (dest) {
      const d = Math.hypot(dest.x - P[0], dest.z - P[2]) / NM;
      g.fillStyle = C.white; g.fillText(dest.id, 504, 16); g.fillStyle = C.green; g.fillText(`${d.toFixed(0)} NM`, 504, 36);
      const gs = r.gs || 0; if (gs > 50) g.fillText(this._clock(d / gs * 3600), 504, 56);
    }
    if (nav?.valid && nav.isLoc) { g.fillStyle = C.magenta; g.fillText(`ILS ${(nav.freq || 0).toFixed(2)}`, 504, dest ? 78 : 16); }
    F(g, 15); g.textAlign = 'left'; g.fillStyle = C.green; g.fillText(`${mode} ${Math.round(range / NM)}`, 8, 500);
  }

  // ---------------------------------------------------------------------------------------------- E/WD
  ewd(g, r) {
    const D = this.ctl.deck, fm = this.fm;
    if (!D) return;
    const lev = D.s.lever, thrLim = this.fm.onGround ? 'TOGA' : Math.max(...lev) > 0.6 ? 'MCT' : 'CLB';
    const n1 = [0, 1].map((i) => D.n1(i)), egt = [0, 1].map((i) => (this.sys.eng?.[i]?.itt ?? 15)), n2 = [0, 1].map((i) => D.n2(i));
    const ff = [0, 1].map((i) => (r.fuelFlowPph?.[i] || 0) * KG);
    const dial = (x, y, rad, val, min, max, red, txt, on, cmd = null) => {
      const a0 = Math.PI * 0.8, span = Math.PI * 1.15, f = clamp((val - min) / (max - min), 0, 1.05);
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rad, a0, a0 + span * clamp((red - min) / (max - min), 0, 1)); g.stroke();
      g.strokeStyle = C.red; g.lineWidth = 4; g.beginPath(); g.arc(x, y, rad, a0 + span * clamp((red - min) / (max - min), 0, 1), a0 + span); g.stroke();
      if (!on) { F(g, 22); g.fillStyle = C.amber; g.textAlign = 'center'; g.fillText('XX', x, y + 24); return; }
      const a = a0 + span * f;
      g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10); g.lineTo(x + Math.cos(a) * (rad + 6), y + Math.sin(a) * (rad + 6)); g.stroke();
      if (cmd != null) { const ac = a0 + span * clamp((cmd - min) / (max - min), 0, 1); g.fillStyle = C.cyan; g.beginPath(); g.arc(x + Math.cos(ac) * (rad + 6), y + Math.sin(ac) * (rad + 6), 5, 0, 7); g.fill(); }
      g.fillStyle = '#000'; g.strokeStyle = C.grey; g.lineWidth = 1.5; g.fillRect(x - 6, y + 14, 66, 28); g.strokeRect(x - 6, y + 14, 66, 28);
      F(g, 24); g.fillStyle = C.green; g.textAlign = 'right'; g.fillText(txt, x + 56, y + 29);
    };
    const pw = (i) => D.running(i) || D.n2(i) > 2;
    for (let i = 0; i < 2; i++) {
      const x = i ? 330 : 120;
      dial(x, 78, 56, n1[i], 19, 110, 104, n1[i].toFixed(1), true, D.leverThrottle(lev[i]) * 100);
      dial(x, 196, 44, egt[i], 0, 1100, 950, String(Math.round(egt[i])), true);
      F(g, 20); g.fillStyle = pw(i) ? C.green : C.amber; g.textAlign = 'right'; g.fillText(n2[i].toFixed(1), x + 40, 268);
      g.fillText(String(Math.round(ff[i] / 10) * 10), x + 40, 292);
    }
    F(g, 18); g.fillStyle = C.white; g.textAlign = 'center';
    g.fillText('N1', 226, 64); g.fillStyle = C.cyan; g.fillText('%', 226, 84); g.fillStyle = C.white; g.fillText('EGT', 226, 186); g.fillStyle = C.cyan; g.fillText('°C', 226, 206);
    g.fillStyle = C.white; g.fillText('N2', 226, 268); g.fillText('FF', 226, 292); g.fillStyle = C.cyan; F(g, 14); g.fillText('KG/H', 226, 306);
    // thrust limit, FOB, flaps / slats
    F(g, 18); g.textAlign = 'left'; g.fillStyle = C.cyan; g.fillText(thrLim, 404, 22); g.fillStyle = C.green; g.fillText(`${(D.leverThrottle(Math.max(...lev)) * 100).toFixed(1)}%`, 404, 44);
    g.fillStyle = C.white; g.fillText('FOB :', 20, 330); g.fillStyle = C.green; g.fillText(`${Math.round((r.fuelTotalLbs || 0) * KG / 10) * 10} KG`, 82, 330);
    const fi = this.ctl.flapIdx(), nm = fm.spec.flapNames[fi];
    g.fillStyle = C.white; g.textAlign = 'center'; g.fillText('S', 300, 314); g.fillText('F', 440, 314);
    const sl = [0, 18, 18, 22, 22, 27][fi] / 27, fl = [0, 0, 10, 15, 20, 35][fi] / 35;
    g.fillStyle = C.green; g.beginPath(); g.moveTo(352, 318); g.lineTo(352 - 50 * sl, 318 + 14 * sl); g.lineTo(346 - 50 * sl, 312 + 14 * sl); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(380, 318); g.lineTo(380 + 56 * fl, 318 + 18 * fl); g.lineTo(386 + 56 * fl, 312 + 18 * fl); g.closePath(); g.fill();
    g.fillStyle = C.white; g.fillRect(352, 312, 28, 8);
    if (fi) { g.fillStyle = C.cyan; F(g, 18); g.fillText(nm, 366, 342); }
    // warning / memo area
    g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(10, 356); g.lineTo(502, 356); g.moveTo(330, 362); g.lineTo(330, 500); g.stroke();
    let y = 378;
    F(g, 18); g.textAlign = 'left';
    for (const w of D.warnings()) { if (y > 496) break; g.fillStyle = C.red; g.fillText(w, 16, y); y += 22; }
    for (const c of D.cautions()) { if (y > 496) break; g.fillStyle = C.amber; g.fillText(c, 16, y); y += 22; }
    for (const [t, cc] of D.memo()) { if (y > 496) break; g.fillStyle = cc === 'c' ? C.cyan : C.green; g.fillText(t, 16, y); y += 22; }
    // right column memos
    let y2 = 378;
    const side = [];
    if (this.sys.ap.on) side.push(['AP ' + this.ctl.apN, C.green]);
    if (this.ctl.athr.arm) side.push(['A/THR', this.ctl.athr.active ? C.green : C.cyan]);
    if (D.s.apu >= 1) side.push(['APU AVAIL', C.green]);
    if (D.s.ir.some((x, i) => x > 0 && D.s.irT[i] > 0)) side.push(['IR ALIGN', C.green]);
    for (const [t, cc] of side) { g.fillStyle = cc; g.fillText(t, 340, y2); y2 += 22; }
  }

  // ---------------------------------------------------------------------------------------------- SD
  sd(g, r) {
    const D = this.ctl.deck;
    if (!D) return;
    const page = D.s.page || D.autoPage || 'door';
    const title = { eng: 'ENGINE', bleed: 'BLEED', press: 'CAB PRESS', elec: 'ELEC', hyd: 'HYD', fuel: 'FUEL', apu: 'APU', cond: 'COND', door: 'DOOR/OXY', wheel: 'WHEEL', fctl: 'F/CTL', sts: 'STATUS', cruise: 'CRUISE' }[page] || page.toUpperCase();
    F(g, 22); g.textAlign = 'left'; g.fillStyle = C.white; g.fillText(title, 14, 22);
    g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(14, 36); g.lineTo(14 + g.measureText(title).width, 36); g.stroke();
    const fn = this['_sd_' + page];
    if (fn) fn.call(this, g, r, D);
    // permanent data
    g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(6, 430); g.lineTo(506, 430); g.moveTo(170, 430); g.lineTo(170, 506); g.moveTo(340, 430); g.lineTo(340, 506); g.stroke();
    const oat = r.oat ?? 15, tat = oat + ((r.tas || 0) / 87) ** 2;
    F(g, 18); g.fillStyle = C.white; g.fillText('TAT', 14, 452); g.fillText('SAT', 14, 478); g.fillStyle = C.green; g.fillText(`${tat >= 0 ? '+' : ''}${Math.round(tat)}`, 60, 452); g.fillText(`${oat >= 0 ? '+' : ''}${Math.round(oat)}`, 60, 478);
    g.fillStyle = C.cyan; g.fillText('°C', 112, 452); g.fillText('°C', 112, 478);
    const h = (this.world?.time ?? 10.5);
    g.fillStyle = C.green; F(g, 24); g.textAlign = 'center'; g.fillText(`${pad(Math.floor(h), 2)} ${pad(Math.floor((h % 1) * 60), 2)}`, 255, 466);
    F(g, 18); g.textAlign = 'left'; g.fillStyle = C.white; g.fillText('GW', 350, 466); g.fillStyle = C.green; g.fillText(`${Math.round((this.fm.spec.mass + (this.fm.massDelta || 0)) / 100) * 100}`, 390, 466); g.fillStyle = C.cyan; g.fillText('KG', 466, 466);
  }

  _pipe(g, pts, ok) { g.strokeStyle = ok ? C.green : C.amber; g.lineWidth = 3; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
  _lbl(g, t, x, y, c = C.white, size = 18, al = 'center') { F(g, size); g.fillStyle = c; g.textAlign = al; g.fillText(t, x, y); }

  _sd_eng(g, r, D) {
    for (let i = 0; i < 2; i++) {
      const x = i ? 380 : 130, on = D.running(i) || D.n2(i) > 2, e = r.engines?.[i] || {};
      this._lbl(g, `${Math.round((e.fuelUsed || 0) * KG)}`, x, 90, C.green, 22);
      this._lbl(g, `${(e.oilQty ?? 17).toFixed(1)}`, x, 160, C.green, 22);
      this._lbl(g, `${Math.round(e.oilPress || 0)}`, x, 230, on ? C.green : C.amber, 22);
      this._lbl(g, `${Math.round(e.oilTemp || 20)}`, x, 290, C.green, 22);
      this._lbl(g, `${(D.n1(i) * 0.012).toFixed(1)}`, x, 350, C.green, 20);
      this._lbl(g, (this.sys.eng?.[i]?.starter ? 'A' : ''), x + 50, 380, C.green, 18);
    }
    for (const [t, y] of [['F.USED', 90], ['OIL QT', 160], ['OIL PSI', 230], ['OIL °C', 290], ['VIB N1', 350]]) this._lbl(g, t, 255, y, C.white, 17);
    this._lbl(g, 'KG', 255, 110, C.cyan, 15);
    this._lbl(g, 'IGN', 255, 400, D.s.engMode === 2 ? C.white : C.dark, 18);
    const bleed = [0, 1].some((i) => D.bleedFor(i));
    this._lbl(g, `${bleed ? 40 : 0} PSI`, 255, 420, bleed ? C.green : C.amber, 16);
  }

  _sd_elec(g, r, D) {
    const box = (x, y, t, on, v = '') => { g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(x - 42, y - 30, 84, 66); this._lbl(g, t, x, y - 16, on ? C.white : C.amber, 17); if (v) this._lbl(g, v, x, y + 12, on ? C.green : C.amber, 16); };
    const bat = (i) => D.s.bat[i];
    box(150, 80, 'BAT 1', bat(0), `${(r.volts || (bat(0) ? 27.5 : 0)).toFixed(0)} V`);
    box(362, 80, 'BAT 2', bat(1), `${(r.volts || (bat(1) ? 27.5 : 0)).toFixed(0)} V`);
    this._lbl(g, 'DC BAT', 256, 70, D.pw() ? C.green : C.amber, 18);
    this._lbl(g, 'DC 1', 70, 170, D.acPower() ? C.green : C.amber, 18); this._lbl(g, 'DC ESS', 256, 170, D.pw() ? C.green : C.amber, 18); this._lbl(g, 'DC 2', 442, 170, D.acPower() ? C.green : C.amber, 18);
    this._lbl(g, 'AC 1', 70, 240, D.acPower() ? C.green : C.amber, 18); this._lbl(g, 'AC ESS', 256, 240, D.acPower() ? C.green : C.amber, 18); this._lbl(g, 'AC 2', 442, 240, D.acPower() ? C.green : C.amber, 18);
    box(80, 340, 'GEN 1', D.genOn(0), D.genOn(0) ? '115 V' : '');
    box(432, 340, 'GEN 2', D.genOn(1), D.genOn(1) ? '115 V' : '');
    box(220, 360, 'APU GEN', D.apuGenOn(), D.apuGenOn() ? '115 V' : '');
    if (D.extAvail()) box(300, 360, 'EXT PWR', D.extOn(), D.extOn() ? '115 V' : 'AVAIL');
    this._pipe(g, [[80, 306], [80, 254]], D.genOn(0)); this._pipe(g, [[432, 306], [432, 254]], D.genOn(1));
    this._pipe(g, [[220, 326], [220, 290], [100, 290], [100, 254]], D.apuGenOn());
  }

  _sd_hyd(g, r, D) {
    const hp = D.hydPress(), names = ['GREEN', 'BLUE', 'YELLOW'];
    for (let i = 0; i < 3; i++) {
      const x = 100 + i * 156, ok = hp[i] > 1500;
      this._lbl(g, names[i], x, 70, ok ? C.white : C.amber, 20); this._lbl(g, String(hp[i]), x, 98, ok ? C.green : C.amber, 22);
      g.fillStyle = ok ? C.green : C.amber; g.beginPath(); g.moveTo(x, 112); g.lineTo(x - 9, 128); g.lineTo(x + 9, 128); g.closePath(); g.fill();
      this._pipe(g, [[x, 128], [x, 330]], ok);
      g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(x - 26, 340, 52, 40);
      const src = i === 0 ? (D.s.greenEdp && D.running(0)) : i === 1 ? (D.s.blueElec && hp[1] > 0) : (D.s.yellowEdp && D.running(1));
      this._lbl(g, i === 1 ? 'ELEC' : `ENG ${i ? 2 : 1}`, x, 400, C.white, 16);
      this._pipe(g, [[x - 18, 360], [x + 18, 360]], src);
    }
    this._lbl(g, 'PTU', 256, 220, D.s.ptu ? C.green : C.amber, 18);
    this._lbl(g, 'ELEC', 410, 250, D.s.yellowElec ? C.green : C.white, 16);
  }

  _sd_fuel(g, r, D) {
    const t = r.fuelTanks || {}, tot = (r.fuelTotalLbs || 0) * KG;
    const L = (t.left ?? (r.fuelTotalLbs || 0) / 2) * KG, Rr = (t.right ?? (r.fuelTotalLbs || 0) / 2) * KG;
    this._lbl(g, 'F.USED', 256, 60, C.white, 17);
    this._lbl(g, String(Math.round(Math.max(0, (this.fm.spec.fuelRef || 8000) - tot) / 10) * 10), 256, 84, C.green, 20);
    g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(20, 300); g.lineTo(120, 240); g.lineTo(392, 240); g.lineTo(492, 300); g.lineTo(492, 360); g.lineTo(20, 360); g.closePath(); g.stroke();
    this._lbl(g, String(Math.round(L / 10) * 10), 110, 330, C.green, 24); this._lbl(g, String(Math.round(Rr / 10) * 10), 402, 330, C.green, 24);
    this._lbl(g, '0', 256, 330, C.green, 24);
    const pumps = [['l1', 90], ['l2', 140], ['c1', 220], ['c2', 292], ['r1', 372], ['r2', 422]];
    for (const [k, x] of pumps) { const on = D.s.pump[k]; g.strokeStyle = on ? C.green : C.amber; g.lineWidth = 2; g.strokeRect(x - 12, 250, 24, 24); if (on) { g.beginPath(); g.moveTo(x, 250); g.lineTo(x, 274); g.stroke(); } else this._lbl(g, 'LO', x, 262, C.amber, 12); }
    this._pipe(g, [[90, 250], [90, 180], [422, 180], [422, 250]], D.s.xfeed);
    this._lbl(g, 'X FEED', 256, 168, D.s.xfeed ? C.green : C.white, 15);
    for (let i = 0; i < 2; i++) { const x = i ? 422 : 90; this._pipe(g, [[x, 180], [x, 110]], D.s.master[i]); this._lbl(g, String(i + 1), x, 96, D.running(i) ? C.white : C.amber, 20); }
    this._lbl(g, 'FOB', 60, 400, C.white, 18); this._lbl(g, `${Math.round(tot / 10) * 10} KG`, 150, 400, C.green, 20);
  }

  _sd_apu(g, r, D) {
    const s = D.s, avail = s.apu >= 1;
    if (avail) this._lbl(g, 'AVAIL', 256, 60, C.green, 22);
    g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(40, 80, 120, 90);
    this._lbl(g, 'APU GEN', 100, 100, D.apuGenOn() ? C.white : C.amber, 17);
    if (avail) { this._lbl(g, '100 %', 100, 126, C.green, 17); this._lbl(g, '115 V', 100, 148, C.green, 17); }
    this._lbl(g, 'BLEED', 380, 100, C.white, 17); this._lbl(g, avail && s.apuBleed ? '35 PSI' : 'XX', 380, 126, avail ? C.green : C.amber, 17);
    const n = s.apu * 100, egt = s.apu > 0 ? 300 + 380 * Math.sin(Math.min(1, s.apu) * Math.PI * 0.9) : (r.oat ?? 15);
    const dial = (x, y, val, max, red, txt, lab) => { const a0 = Math.PI * 0.8, sp = Math.PI * 1.15; g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 50, a0, a0 + sp); g.stroke(); const a = a0 + sp * clamp(val / max, 0, 1); g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 54, y + Math.sin(a) * 54); g.stroke(); g.strokeStyle = C.red; g.beginPath(); g.arc(x, y, 50, a0 + sp * red / max, a0 + sp); g.stroke(); this._lbl(g, txt, x + 20, y + 30, C.green, 20); this._lbl(g, lab, x - 110, y, C.white, 18); };
    dial(300, 240, n, 110, 107, String(Math.round(n)), 'N  %');
    dial(300, 360, egt, 1100, 900, String(Math.round(egt)), 'EGT °C');
    this._lbl(g, s.apuMaster ? 'FLAP OPEN' : '', 420, 400, C.green, 16);
  }

  _sd_bleed(g, r, D) {
    const s = D.s;
    for (let i = 0; i < 2; i++) {
      const x = i ? 400 : 112, on = s.bleed[i] && D.running(i);
      this._pipe(g, [[x, 380], [x, 200]], on); this._lbl(g, `${i + 1}`, x, 400, C.white, 20); this._lbl(g, on ? '40' : 'XX', x, 180, on ? C.green : C.amber, 18);
      this._lbl(g, `PACK ${i + 1}`, x, 80, s.pack[i] ? C.white : C.amber, 17);
      this._pipe(g, [[x, 200], [x, 100]], s.pack[i] && (on || D.bleedFor(i)));
    }
    this._pipe(g, [[112, 260], [400, 260]], s.xbleed === 2 || (s.xbleed === 1 && s.apu >= 1 && s.apuBleed));
    this._lbl(g, 'APU', 256, 400, C.white, 18); this._pipe(g, [[256, 380], [256, 260]], s.apu >= 1 && s.apuBleed);
    this._lbl(g, 'RAM AIR', 256, 120, C.white, 15);
  }

  _sd_door(g, r, D) {
    g.strokeStyle = C.white; g.lineWidth = 2;
    g.beginPath(); g.moveTo(256, 50); g.bezierCurveTo(296, 60, 300, 110, 300, 140); g.lineTo(300, 390); g.lineTo(256, 420); g.lineTo(212, 390); g.lineTo(212, 140); g.bezierCurveTo(212, 110, 216, 60, 256, 50); g.stroke();
    const open = (this.ctl.ac?.door || 0) > 0.05;
    const door = (x, y, lbl, o) => { g.fillStyle = o ? C.amber : C.green; g.fillRect(x - 6, y - 10, 12, 20); if (o) this._lbl(g, lbl, x < 256 ? x - 60 : x + 60, y, C.amber, 15); };
    door(212, 130, 'CABIN', open); door(300, 130, 'CABIN', false); door(212, 370, 'CABIN', false); door(300, 370, 'CABIN', false);
    door(300, 190, 'CARGO', open); door(300, 330, 'CARGO', open);
    this._lbl(g, 'OXY', 400, 60, C.white, 17); this._lbl(g, '1850', 460, 60, C.green, 17);
  }

  _sd_wheel(g, r, D) {
    const fm = this.fm, gp = fm.gearPos ?? 1, gs = fm.gearState || [];
    const tri = (x, y) => { const down = gp > 0.99, tr = gp > 0.01 && gp < 0.99; g.fillStyle = down ? C.green : tr ? C.red : '#000'; g.strokeStyle = down ? C.green : C.red; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 22, y); g.lineTo(x + 22, y); g.lineTo(x, y + 30); g.closePath(); if (down || tr) g.fill(); else g.stroke(); };
    tri(256, 70); tri(110, 190); tri(402, 190);
    this._lbl(g, 'LDG DOOR', 256, 130, C.white, 15);
    for (let i = 0; i < 4; i++) { const x = [70, 150, 362, 442][i], hot = 80 + (gs[i < 2 ? 1 : 2]?.brakeHeat || 0); g.strokeStyle = C.white; g.strokeRect(x - 30, 280, 60, 54); this._lbl(g, String(Math.round(hot / 5) * 5), x, 300, C.green, 18); this._lbl(g, '°C', x, 322, C.cyan, 14); }
    this._lbl(g, `${i18n(D)}`, 256, 300, C.green, 18);
    this._lbl(g, D.s.ab ? `AUTO BRK ${D.abName()}` : '', 256, 380, C.green, 17);
    this._lbl(g, fm.controls.parkingBrake ? 'PARK BRK' : '', 256, 404, C.green, 17);
  }

  _sd_fctl(g, r, D) {
    const s = this.fm.surf || {}, hp = D.hydPress();
    const surf = (x, y, val, lbl, ok) => { g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 50); g.lineTo(x, y + 50); g.stroke(); g.fillStyle = ok ? C.green : C.amber; g.beginPath(); const yy = y + clamp(val, -1, 1) * 48; g.moveTo(x - 4, yy); g.lineTo(x - 16, yy - 7); g.lineTo(x - 16, yy + 7); g.closePath(); g.fill(); this._lbl(g, lbl, x, y + 70, C.white, 15); };
    surf(70, 150, -(s.aileron || 0), 'L AIL', hp[0] > 1500); surf(442, 150, s.aileron || 0, 'R AIL', hp[0] > 1500);
    surf(150, 340, -(s.elevator || 0), 'L ELEV', hp[0] > 1500); surf(362, 340, -(s.elevator || 0), 'R ELEV', hp[2] > 1500);
    this._lbl(g, 'RUD', 256, 290, C.white, 16);
    g.strokeStyle = C.white; g.beginPath(); g.arc(256, 340, 40, Math.PI * 0.25, Math.PI * 0.75); g.stroke();
    const ra = Math.PI / 2 - clamp(s.rudder || 0, -1, 1) * 0.6; g.strokeStyle = C.green; g.lineWidth = 3; g.beginPath(); g.moveTo(256, 300); g.lineTo(256 + Math.cos(ra) * 44, 300 + Math.sin(ra) * 44); g.stroke();
    // spoilers
    const sb = Math.max(this.fm.speedbrakePos || 0, this.fm.controls.speedbrake || 0);
    for (let i = 0; i < 5; i++) { const ext = sb > 0.05 || (i > 0 && Math.abs(s.aileron || 0) > 0.2); for (const sgn of [-1, 1]) { const x = 256 + sgn * (40 + i * 28); g.fillStyle = C.green; g.fillRect(x - 8, 92 - (ext ? 16 : 0), 16, 4); if (ext) { g.beginPath(); g.moveTo(x, 76); g.lineTo(x - 6, 86); g.lineTo(x + 6, 86); g.closePath(); g.fill(); } } }
    this._lbl(g, 'SPD BRK', 256, 120, C.white, 15);
    this._lbl(g, 'PITCH TRIM', 256, 200, C.white, 15); this._lbl(g, `${(-(this.fm.controls.trim || 0) * 4).toFixed(1)}°`, 256, 222, C.green, 18);
  }

  _sd_cruise(g, r, D) {
    this._lbl(g, 'ENG', 40, 60, C.white, 18, 'left');
    for (let i = 0; i < 2; i++) { const x = i ? 360 : 150; this._lbl(g, String(Math.round((r.engines?.[i]?.fuelUsed || 0) * KG)), x, 90, C.green, 20); this._lbl(g, (r.engines?.[i]?.oilQty ?? 17).toFixed(1), x, 130, C.green, 20); }
    this._lbl(g, 'F.USED', 256, 90, C.white, 16); this._lbl(g, 'OIL', 256, 130, C.white, 16);
    this._lbl(g, 'AIR', 40, 200, C.white, 18, 'left');
    this._lbl(g, 'CKPT 22   FWD 22   AFT 23', 256, 330, C.green, 18);
    this._lbl(g, 'LDG ELEV AUTO', 256, 230, C.white, 16);
    this._lbl(g, `ΔP ${(!this.fm.onGround ? Math.min(8.1, (r.altitude || 0) / 4500) : 0).toFixed(1)} PSI`, 256, 260, C.green, 18);
    this._lbl(g, `CAB ALT ${Math.round(Math.min(8000, (r.altitude || 0) * 0.2) / 50) * 50} FT`, 256, 290, C.green, 18);
  }

  _sd_sts(g, r, D) {
    const c = D.cautions();
    this._lbl(g, c.length ? 'INOP SYS' : 'NORMAL', 256, 90, c.length ? C.amber : C.green, 22);
    let y = 130;
    for (const t of c) { this._lbl(g, t, 40, y, C.amber, 18, 'left'); y += 24; }
  }

  _sd_press(g, r) { this._sd_cruise(g, r, this.ctl.deck); }
  _sd_cond(g, r) { this._lbl(g, 'CKPT 22   FWD 22   AFT 23', 256, 200, C.green, 20); this._lbl(g, 'HOT AIR', 256, 300, C.white, 18); }

  // ---------------------------------------------------------------------------------------------- ISIS
  isis(g, r) {
    const pitch = r.pitch || 0, bank = r.bank || 0, cx = 256, cy = 256, ppd = 9;
    g.save(); g.beginPath(); g.rect(110, 70, 292, 370); g.clip();
    g.translate(cx, cy); g.rotate(-bank * DEG);
    g.fillStyle = C.sky; g.fillRect(-500, -900 + pitch * ppd, 1000, 900); g.fillStyle = C.gnd; g.fillRect(-500, pitch * ppd, 1000, 900);
    g.strokeStyle = C.white; g.lineWidth = 3; g.beginPath(); g.moveTo(-500, pitch * ppd); g.lineTo(500, pitch * ppd); g.stroke();
    for (let p = -20; p <= 20; p += 5) { if (!p) continue; const y = (pitch - p) * ppd, w = p % 10 ? 40 : 80; g.beginPath(); g.moveTo(-w / 2, y); g.lineTo(w / 2, y); g.stroke(); }
    g.restore();
    g.fillStyle = C.yellow; for (const s of [-1, 1]) g.fillRect(cx + s * 40 - (s > 0 ? 0 : 60), cy - 5, 60, 10); g.fillRect(cx - 6, cy - 6, 12, 12);
    const ias = r.ias || 0, alt = r.altitude || 0;
    g.fillStyle = C.dark; g.fillRect(0, 70, 108, 370); g.fillRect(404, 70, 108, 370);
    F(g, 30); g.textAlign = 'center'; g.fillStyle = C.white;
    for (let s = Math.floor((ias - 40) / 10) * 10; s < ias + 40; s += 10) { const y = cy - (s - ias) * 4.4; if (s >= 30 && s % 20 === 0) g.fillText(String(s), 54, y); }
    for (let a = Math.floor((alt - 400) / 100) * 100; a < alt + 400; a += 100) { const y = cy - (a - alt) * 0.48; if (a % 500 === 0) g.fillText(String(a), 458, y); }
    g.fillStyle = '#000'; g.strokeStyle = C.yellow; g.lineWidth = 3; g.fillRect(4, cy - 24, 100, 48); g.strokeRect(4, cy - 24, 100, 48); g.fillRect(408, cy - 24, 100, 48); g.strokeRect(408, cy - 24, 100, 48);
    F(g, 34); g.fillStyle = C.white; g.fillText(String(Math.round(ias)), 54, cy + 2); g.fillText(String(Math.round(alt)), 458, cy + 2);
    const baro = this.sys.state.altimeter?.baro ?? 29.92;
    F(g, 28); g.fillStyle = C.cyan; g.fillText(Math.abs(baro - 29.92) < 0.005 ? 'STD' : `${Math.round(baro * 33.8639)} HPA`, 256, 480);
    if ((r.mach || 0) > 0.45) { g.fillStyle = C.white; g.fillText(`M.${pad((r.mach || 0) * 100, 2)}`, 60, 480); }
  }

  // ---------------------------------------------------------------------------------------------- MCDU
  mcduPage(g, r, side, H) {
    const ctl = this.ctl, M = ctl.mcdu[side], v = this.fm.spec.vSpeeds || {}, dest = ctl.dest;
    const lh = (H - 30) / 14, Y = (row) => 22 + row * lh;
    const txt = (t, row, al, c = C.white, size = 26) => { F(g, size); g.fillStyle = c; g.textAlign = al; g.fillText(t, al === 'left' ? 12 : al === 'right' ? 500 : 256, Y(row)); };
    const small = (t, row, al, c = C.white) => txt(t, row, al, c, 20);
    const P = this.fm.pos, near = (this.world?.nearestAirport?.(P[0], P[2])?.airport?.id) || '----';
    switch (M.page) {
      case 'init':
        txt('INIT', 0, 'center');
        small('CO RTE', 1, 'left'); txt('----------', 2, 'left', C.amber); small('FROM/TO', 1, 'right'); txt(`${near}/${dest?.id ?? '----'}`, 2, 'right', dest ? C.cyan : C.amber);
        small('FLT NBR', 5, 'left'); txt('SWR320', 6, 'left', C.cyan); small('COST INDEX', 9, 'left'); txt('30', 10, 'left', C.cyan);
        small('CRZ FL/TEMP', 11, 'left'); txt(`FL${ctl.crzFl ?? 370}/-56°`, 12, 'left', C.cyan); small('TROPO', 11, 'right'); txt('36090', 12, 'right', C.cyan);
        break;
      case 'perf': {
        txt('TAKE OFF', 0, 'center', C.white);
        small('V1', 1, 'left'); txt(String(v.v1), 2, 'left', C.cyan); small('VR', 3, 'left'); txt(String(v.vr), 4, 'left', C.cyan); small('V2', 5, 'left'); txt(String(v.v2), 6, 'left', C.cyan);
        small('FLAPS/THS', 5, 'right'); txt(`1/UP${(this.fm.controls.trim || 0) >= 0 ? '0.5' : '0.0'}`, 6, 'right', C.cyan);
        small('FLEX TO TEMP', 7, 'right'); txt('50°', 8, 'right', C.cyan); small('TRANS ALT', 7, 'left'); txt('5000', 8, 'left', C.cyan);
        small('THR RED/ACC', 9, 'left'); txt('1500/1500', 10, 'left', C.cyan);
        txt('NEXT PHASE>', 12, 'right');
        break;
      }
      case 'prog': {
        txt(`${this.fm.onGround ? 'TAKE OFF' : (r.vsi || 0) > 400 ? 'CLB' : (r.vsi || 0) < -400 ? 'DES' : 'CRZ'}`, 0, 'center', C.green);
        small('CRZ', 1, 'left'); txt(`FL${ctl.crzFl ?? 370}`, 2, 'left', C.cyan); small('OPT', 1, 'center'); txt('FL370', 2, 'center', C.green);
        if (dest) { const d = Math.hypot(dest.x - P[0], dest.z - P[2]) / NM; small('TO', 5, 'left'); txt(dest.id, 6, 'left', C.green); small('DIST', 5, 'right'); txt(`${d.toFixed(0)}`, 6, 'right', C.green); }
        small('BRG / DIST', 9, 'left'); txt('---° /----.-', 10, 'left'); small('REQUIRED  ESTIMATED', 11, 'center'); txt('0.37NM    0.07NM', 12, 'center', C.green, 22);
        break;
      }
      case 'f-pln': {
        small(' FROM', 0, 'left'); txt(near, 1, 'left', C.green);
        if (dest) { const d = Math.hypot(dest.x - P[0], dest.z - P[2]) / NM; txt(dest.id, 3, 'left', C.green); txt(`${Math.round(d)}NM`, 3, 'right', C.green); }
        txt('------END OF F-PLN------', 5, 'center', C.white, 22);
        small(' DEST', 11, 'left'); txt(`${dest?.id ?? '----'}`, 12, 'left'); txt(dest ? '' : 'INIT: FROM/TO', 12, 'right', C.amber, 20);
        break;
      }
      case 'radnav': {
        txt('RADIO NAV', 0, 'center');
        const st = this.sys.state;
        small('VOR1/FREQ', 1, 'left'); txt((st.nav2?.active ?? 0).toFixed(2), 2, 'left', C.cyan); small('ILS /FREQ', 5, 'left'); txt((st.nav1?.active ?? 0).toFixed(2), 6, 'left', C.magenta);
        small('CRS', 7, 'left'); txt(String(st.nav1?.obs ?? 0).padStart(3, '0'), 8, 'left', C.cyan); small('ADF1/FREQ', 9, 'left'); txt(String(st.adf?.active ?? '----'), 10, 'left', C.cyan);
        break;
      }
      case 'data': txt('DATA INDEX', 0, 'center'); for (const [i, t] of ['POSITION MONITOR', 'IRS MONITOR', 'GPS MONITOR', 'A/C STATUS'].entries()) txt(`<${t}`, 2 + i * 2, 'left'); break;
      case 'fuel-pred': txt('FUEL PRED', 0, 'center'); small('FOB', 7, 'left'); txt(`${((r.fuelTotalLbs || 0) * KG / 1000).toFixed(1)}`, 8, 'left', C.green); small('GW', 7, 'right'); txt(`${((this.fm.spec.mass + (this.fm.massDelta || 0)) / 1000).toFixed(1)}`, 8, 'right', C.green); break;
      default:
        txt('MCDU MENU', 0, 'center');
        txt('<FMGC (REQ)', 2, 'left', C.green); txt('<ATSU', 4, 'left'); txt('<AIDS', 6, 'left'); txt('<CFDS', 8, 'left');
        txt('SELECT DESIRED SYSTEM', 12, 'center', C.white, 20);
    }
    // scratchpad
    F(g, 24); g.textAlign = 'left'; g.fillStyle = /NOT IN/.test(M.sp) ? C.amber : C.white; g.fillText(M.sp, 12, Y(13));
  }

  // ---------------------------------------------------------------------------------------------- FCU windows
  // the FG FCU face (fcu_panel_emit: the strip from the captain's EFIS baro window to the F/O's) mapped linearly
  fcu(g, S) {
    const ctl = this.ctl, F_ = ctl.fcu, W = S.w, H = S.h, X0 = -0.115, X1 = 0.125;
    const px = (x) => ((x - X0) / (X1 - X0)) * W;
    g.textBaseline = 'middle';
    const seg = (t, x, c = '#ffb24a') => { g.font = `bold ${Math.round(H * 0.8)}px "Courier New", monospace`; g.fillStyle = c; g.shadowColor = c; g.shadowBlur = 4; g.textAlign = 'center'; g.fillText(t, px(x), H * 0.55); g.shadowBlur = 0; };
    // (managed dashes / dots, mode labels: the FG LCD objects; only the selected values are digits)
    if (!F_.spdManaged) seg(F_.mach ? (F_.spd / 600).toFixed(2).slice(1) : pad(F_.spd, 3), -0.0925);
    if (!F_.hdgManaged) seg(pad(F_.hdg, 3), -0.05);
    seg(pad(F_.alt, 5), 0.047);
    if (ctl.vsMode && this.sys.ap.on) seg(`${ctl.mcp.vs >= 0 ? '+' : '-'}${pad(Math.abs(ctl.mcp.vs) / 100, 2)}oo`, 0.1);
  }
}

function i18n(D) { return D.fm?.onGround ? '' : ''; }
