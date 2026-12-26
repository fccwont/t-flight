// Boeing 737-800 glass cockpit: live canvas displays laid over the model's (black) display units.
// Common Display System look: PFD (attitude, speed / altitude tapes, VSI, heading, FMA, ILS deviation),
// ND (MAP mode: compass rose, airports / navaids / runways, track, wind), upper EICAS (N1 / EGT dials, fuel,
// flaps, gear), lower DU (N2 / fuel flow / oil), two CDUs (PROGRESS / TAKEOFF REF), the ISFD, a standby compass
// and the MCP windows (course, IAS, heading, altitude, vertical speed).
// Positions are body metres (B737Aircraft frame); every screen is a plane facing the pilots (+Z), lifted 1.5 mm.
import * as THREE from 'three';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap360 = (a) => ((a % 360) + 360) % 360;
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const pad = (n, w) => String(Math.round(n)).padStart(w, '0');
const NM = 1852;
const Z0 = -16.608 + 0.0016;
const TILT = -Math.atan2(0.9, 0.44); // pedestal DUs / CDUs face (0, 0.9, 0.44)
// [name, centre, size, tilt, canvas px]
export const SCREENS = [
  ['pfdL', [-0.596, 0.366, Z0], [0.19, 0.188], 0, 512],
  ['ndL', [-0.367, 0.3645, Z0], [0.188, 0.189], 0, 512],
  ['eicas', [-0.012, 0.365, Z0], [0.192, 0.192], 0, 512],
  ['ndR', [0.2865, 0.3645, Z0], [0.191, 0.191], 0, 512],
  ['pfdR', [0.518, 0.365, Z0], [0.19, 0.19], 0, 512],
  ['lower', [-0.0175, 0.2015, -16.5045], [0.192, 0.192], TILT, 512],
  ['cduL', [-0.2145, 0.2265, -16.5545], [0.124, 0.092], TILT, 384],
  ['cduR', [0.18, 0.2265, -16.5545], [0.124, 0.092], TILT, 384],
  ['isfd', [-0.1905, 0.4135, Z0 + 0.004], [0.07, 0.072], 0, 256],
  ['rmi', [-0.1905, 0.32, Z0 + 0.001], [0.08, 0.072], 0, 256],
];
// MCP windows (glareshield, z -16.558): [name, x0, x1]
const MCP_Y = [0.699, 0.714], MCP_Z = -16.558 + 0.0012;
export const MCP_WIN = [['crsL', -0.248, -0.21], ['ias', -0.155, -0.112], ['hdg', -0.076, -0.038], ['alt', -0.005, 0.038], ['vs', 0.049, 0.092], ['crsR', 0.176, 0.214]];

const C = { sky: '#2f7fd0', gnd: '#8a5a2b', white: '#f2f2f2', green: '#3fe05a', magenta: '#ff4fff', cyan: '#30e8f0', amber: '#ffb000', red: '#ff3030', grey: '#8a8f96', black: '#000' };

export class B737Displays {
  // layout (optional, the FlightGear deck): { screens: [[name, centre, size, tilt, px], ...], mcp: false } replaces
  // SCREENS / the MCP windows (the FG MCP has its own digit drums)
  constructor({ parent, world, fm, sys, ctl, layout }) {
    Object.assign(this, { parent, world, fm, sys, ctl });
    this.screens = {};
    this.t = 0;
    this.frame = 0;
    for (const [name, c, s, tilt, px] of layout?.screens || SCREENS) {
      const h = Math.round(px * (s[1] / s[0]));
      const cv = document.createElement('canvas');
      cv.width = px; cv.height = h;
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      const me = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), mat);
      me.position.set(...c);
      me.rotation.x = tilt;
      me.userData.noLOD = true;
      parent.add(me);
      this.screens[name] = { cv, g: cv.getContext('2d'), tex, mesh: me, w: px, h };
    }
    if (layout?.mcp === false) return;
    // MCP: one canvas strip, each window a plane with its own UV range
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 64;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    this.mcp = { cv, g: cv.getContext('2d'), tex };
    MCP_WIN.forEach(([, x0, x1], i) => {
      const geo = new THREE.PlaneGeometry(x1 - x0, MCP_Y[1] - MCP_Y[0]);
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / MCP_WIN.length);
      const me = new THREE.Mesh(geo, mat);
      me.position.set((x0 + x1) / 2, (MCP_Y[0] + MCP_Y[1]) / 2, MCP_Z);
      parent.add(me);
    });
  }

  update(dt, r, inside, light = 1) {
    if (!inside || !r) return;
    this.t += dt;
    this.frame++;
    const powered = !!r.powered;
    // round-robin: 2 screens per frame + the MCP
    const names = Object.keys(this.screens);
    for (let k = 0; k < 2; k++) {
      const n = names[(this.frame * 2 + k) % names.length];
      const S = this.screens[n];
      const g = S.g;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#000';
      g.fillRect(0, 0, S.w, S.h);
      if (powered) {
        g.save();
        g.scale(S.w / 512, S.w / 512);
        if (n.startsWith('pfd')) this.pfd(g, r, n === 'pfdR');
        else if (n.startsWith('nd')) this.nd(g, r, n === 'ndR');
        else if (n === 'eicas') this.eicas(g, r);
        else if (n === 'lower') this.lowerDu(g, r);
        else if (n.startsWith('cdu')) this.cdu(g, r, n === 'cduR', S.h * (512 / S.w));
        else if (n === 'isfd') this.isfd(g, r);
        else if (n === 'rmi') this.rmi(g, r);
        g.restore();
      }
      S.tex.needsUpdate = true;
    }
    if (this.mcp && this.frame % 3 === 0) this.drawMcp(powered);
  }

  // ---------------------------------------------------------------------------------------------- PFD
  pfd(g, r, fo) {
    const ctl = this.ctl, W = 512;
    const pitch = r.pitch || 0, bank = r.bank || 0;
    const cx = 230, cy = 250, ppd = 7.2; // px per degree of pitch
    // attitude
    g.save();
    g.beginPath(); g.rect(130, 110, 200, 270); g.clip();
    g.translate(cx, cy); g.rotate(-bank * DEG);
    g.fillStyle = C.sky; g.fillRect(-400, -800 + pitch * ppd, 800, 800);
    g.fillStyle = C.gnd; g.fillRect(-400, pitch * ppd, 800, 800);
    g.strokeStyle = C.white; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-400, pitch * ppd); g.lineTo(400, pitch * ppd); g.stroke();
    g.font = '15px Arial'; g.fillStyle = C.white; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let p = -30; p <= 30; p += 2.5) {
      if (!p) continue;
      const y = (pitch - p) * ppd, w = p % 10 === 0 ? 70 : p % 5 === 0 ? 40 : 18;
      if (Math.abs(y) > 120) continue;
      g.beginPath(); g.moveTo(-w / 2, y); g.lineTo(w / 2, y); g.stroke();
      if (p % 10 === 0) { g.fillText(Math.abs(p), -w / 2 - 16, y); g.fillText(Math.abs(p), w / 2 + 16, y); }
    }
    g.restore();
    // bank scale + pointer
    g.save(); g.translate(cx, cy);
    g.strokeStyle = C.white; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 118, (-90 - 60) * DEG, (-90 + 60) * DEG); g.stroke();
    for (const a of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
      const l = Math.abs(a) % 30 === 0 ? 14 : 8;
      g.save(); g.rotate(a * DEG); g.beginPath(); g.moveTo(0, -118); g.lineTo(0, -118 - l); g.stroke(); g.restore();
    }
    g.fillStyle = C.white; g.beginPath(); g.moveTo(0, -118); g.lineTo(-7, -130); g.lineTo(7, -130); g.closePath(); g.fill();
    g.rotate(-bank * DEG);
    g.beginPath(); g.moveTo(0, -116); g.lineTo(-8, -103); g.lineTo(8, -103); g.closePath(); g.stroke();
    // slip
    g.fillRect(-8 + clamp(r.slip || 0, -1, 1) * 14, -100, 16, 4);
    g.restore();
    // flight director (command bars)
    if (ctl?.fd[fo ? 1 : 0] && r.ap?.on !== undefined) {
      const fd = ctl.fdCmd || { pitch: 0, roll: 0 };
      g.strokeStyle = C.magenta; g.lineWidth = 3;
      g.beginPath(); g.moveTo(cx - 60, cy + clamp(fd.pitch, -8, 8) * ppd); g.lineTo(cx + 60, cy + clamp(fd.pitch, -8, 8) * ppd);
      g.moveTo(cx + clamp(fd.roll, -12, 12) * 4, cy - 60); g.lineTo(cx + clamp(fd.roll, -12, 12) * 4, cy + 60); g.stroke();
    }
    // aircraft symbol
    g.fillStyle = '#000'; g.strokeStyle = C.white; g.lineWidth = 2;
    for (const s of [-1, 1]) { g.fillRect(cx + s * 38 - (s > 0 ? 0 : 42), cy - 4, 42, 8); g.strokeRect(cx + s * 38 - (s > 0 ? 0 : 42), cy - 4, 42, 8); }
    g.fillRect(cx - 4, cy - 4, 8, 8); g.strokeRect(cx - 4, cy - 4, 8, 8);
    // ILS deviation
    const nav = r.nav1;
    if (nav?.valid && nav.isLoc) {
      g.fillStyle = C.magenta; g.strokeStyle = C.white; g.lineWidth = 1.5;
      for (let i = -2; i <= 2; i++) if (i) { g.beginPath(); g.arc(cx + i * 30, 392, 4, 0, 7); g.stroke(); }
      g.beginPath(); const lx = cx + clamp(nav.cdi, -1, 1) * 60; g.moveTo(lx, 384); g.lineTo(lx + 8, 392); g.lineTo(lx, 400); g.lineTo(lx - 8, 392); g.closePath(); g.fill();
      if (nav.gsValid) {
        for (let i = -2; i <= 2; i++) if (i) { g.beginPath(); g.arc(342, cy + i * 30, 4, 0, 7); g.stroke(); }
        const gy = cy - clamp(nav.gs, -1, 1) * 60;
        g.beginPath(); g.moveTo(342, gy - 8); g.lineTo(350, gy); g.lineTo(342, gy + 8); g.lineTo(334, gy); g.closePath(); g.fill();
      }
      g.font = '16px Arial'; g.textAlign = 'left'; g.fillStyle = C.white;
      g.fillText(`${nav.ident || 'ILS'}/${(nav.freq || 0).toFixed(2)}`, 18, 40);
      if (nav.distance != null) g.fillText(`DME ${(nav.distance / NM).toFixed(1)}`, 18, 60);
    }
    // speed tape
    const ias = r.ias || 0, v = r.vSpeeds || {};
    this._tape(g, 30, 110, 70, 270, ias, 10, 4.0, (val) => (val >= 30 ? String(val) : ''), true);
    // speed bug + Vref / limits
    const spdY = (s) => 245 - (s - ias) * 4.0;
    if (ctl) { const y = clamp(spdY(ctl.mcp.spd), 110, 380); g.strokeStyle = C.magenta; g.lineWidth = 2; g.beginPath(); g.moveTo(100, y - 9); g.lineTo(90, y); g.lineTo(100, y + 9); g.stroke(); }
    const vmo = v.vmo || 340;
    g.fillStyle = C.red;
    for (let s = vmo; s < ias + 40; s += 4) { const y = spdY(s); if (y > 108 && y < 380) g.fillRect(96, y - 2, 6, 3); }
    const stall = (r.flapDeg || 0) > 0.5 ? 110 + 30 * (1 - Math.min(1, (r.flapDeg || 0) / 30)) : 150;
    for (let s = stall; s > ias - 40 && !this.fm.onGround; s -= 4) { const y = spdY(s); if (y > 108 && y < 380) g.fillRect(96, y - 2, 6, 3); }
    this._box(g, 18, 228, 76, 34, String(Math.round(ias)), 26);
    // mach / GS
    g.font = '17px Arial'; g.fillStyle = C.white; g.textAlign = 'left';
    g.fillText((r.mach || 0) >= 0.4 ? `.${pad((r.mach || 0) * 1000, 3)}` : `GS ${Math.round(r.gs || 0)}`, 24, 405);
    g.fillStyle = C.magenta; g.fillText(ctl ? String(Math.round(ctl.mcp.spd)) : '', 34, 98);
    // altitude tape
    const alt = r.altitude || 0;
    this._tape(g, 370, 110, 74, 270, alt, 100, 0.66, (val) => (val % 200 === 0 ? String(val) : ''), false);
    if (ctl) {
      const y = clamp(245 - (ctl.mcp.alt - alt) * 0.66, 110, 380);
      g.strokeStyle = C.magenta; g.lineWidth = 2; g.strokeRect(370, y - 9, 8, 18);
      g.font = '18px Arial'; g.fillStyle = C.magenta; g.textAlign = 'center'; g.fillText(String(ctl.mcp.alt), 410, 98);
    }
    this._box(g, 368, 228, 92, 34, String(Math.round(alt)), 24);
    // baro + radio altitude
    g.font = '16px Arial'; g.fillStyle = C.green; g.textAlign = 'center';
    const baro = this.sys?.state?.altimeter?.baro;
    g.fillText(baro && Math.abs(baro - 29.92) > 0.005 ? `${baro.toFixed(2)} IN` : 'STD', 408, 405);
    if ((r.agl ?? 9999) < 2500) { g.font = '22px Arial'; g.fillStyle = C.white; g.fillText(String(Math.round(r.agl)), cx, 360); }
    // VSI
    const vs = r.vsi || 0;
    g.fillStyle = '#333'; g.fillRect(462, 150, 34, 190);
    g.strokeStyle = C.white; g.lineWidth = 1.5;
    const vy = (f) => 245 - Math.sign(f) * (1 - Math.exp(-Math.abs(f) / 1500)) * 95;
    for (const f of [-6000, -2000, -1000, 0, 1000, 2000, 6000]) { const y = vy(f); g.beginPath(); g.moveTo(462, y); g.lineTo(470, y); g.stroke(); }
    g.strokeStyle = C.white; g.lineWidth = 3; g.beginPath(); g.moveTo(500, 245); g.lineTo(468, vy(vs)); g.stroke();
    if (Math.abs(vs) > 400) { g.font = '15px Arial'; g.fillStyle = C.white; g.textAlign = 'center'; g.fillText(String(Math.round(vs / 50) * 50), 480, vs > 0 ? 140 : 352); }
    // heading arc
    const hdg = r.heading || 0;
    g.save(); g.beginPath(); g.rect(110, 410, 250, 100); g.clip();
    g.translate(cx, 560); g.fillStyle = '#333'; g.beginPath(); g.arc(0, 0, 135, 0, 7); g.fill();
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; g.font = '15px Arial'; g.textAlign = 'center';
    for (let a = 0; a < 360; a += 5) {
      const ang = wrap180(a - hdg) * DEG;
      if (Math.abs(ang) > 0.8) continue;
      g.save(); g.rotate(ang); g.beginPath(); g.moveTo(0, -135); g.lineTo(0, a % 10 ? -128 : -122); g.stroke();
      if (a % 30 === 0) g.fillText(String(a / 10), 0, -108);
      g.restore();
    }
    if (ctl) { g.save(); g.rotate(wrap180(ctl.mcp.hdg - hdg) * DEG); g.strokeStyle = C.magenta; g.strokeRect(-8, -142, 16, 8); g.restore(); }
    g.restore();
    this._box(g, cx - 28, 416, 56, 26, pad(hdg, 3), 20);
    // FMA
    const fma = ctl?.fma(r) || ['', '', '', ''];
    g.strokeStyle = C.white; g.lineWidth = 1;
    g.beginPath(); for (const x of [180, 300]) { g.moveTo(x, 4); g.lineTo(x, 50); } g.stroke();
    g.font = 'bold 19px Arial'; g.textAlign = 'center'; g.fillStyle = C.green;
    g.fillText(fma[0], 120, 22); g.fillText(fma[1], 240, 22); g.fillText(fma[2], 360, 22);
    g.font = '15px Arial'; g.fillStyle = C.white; g.fillText(fma[4] || '', 240, 42); g.fillText(fma[5] || '', 360, 42);
    if (fma[3]) { g.font = 'bold 24px Arial'; g.fillStyle = C.green; g.fillText(fma[3], cx, 80); }
    // warnings
    if (r.stickShaker || r.stallWarning) { g.font = 'bold 22px Arial'; g.fillStyle = C.red; g.fillText('STALL', cx, 190); }
    if (r.overspeed) { g.font = 'bold 20px Arial'; g.fillStyle = C.red; g.fillText('OVERSPEED', cx, 300); }
    if (r.agl < 50 && r.vsi < -1200 && !this.fm.onGround) { g.font = 'bold 22px Arial'; g.fillStyle = C.red; g.fillText('PULL UP', cx, 320); }
  }

  _tape(g, x, y, w, h, val, step, pxPer, label, left) {
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = '#3a3d42'; g.fillRect(x, y, w, h);
    const mid = y + h / 2 - 10;
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; g.font = '17px Arial';
    g.textAlign = left ? 'right' : 'left'; g.textBaseline = 'middle';
    const base = Math.floor(val / step) * step;
    for (let k = -8; k <= 8; k++) {
      const v = base + k * step, yy = mid - (v - val) * pxPer + 10;
      if (yy < y - 10 || yy > y + h + 10 || v < 0) continue;
      g.beginPath();
      if (left) { g.moveTo(x + w - 10, yy); g.lineTo(x + w, yy); } else { g.moveTo(x, yy); g.lineTo(x + 10, yy); }
      g.stroke();
      const l = label(v);
      if (l) g.fillText(l, left ? x + w - 14 : x + 14, yy);
    }
    g.restore();
  }

  _box(g, x, y, w, h, txt, fs) {
    g.fillStyle = '#000'; g.strokeStyle = C.white; g.lineWidth = 2;
    g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h);
    g.font = `${fs}px Arial`; g.fillStyle = C.white; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(txt, x + w / 2, y + h / 2 + 1);
  }

  // ---------------------------------------------------------------------------------------------- ND
  nd(g, r, fo) {
    const ctl = this.ctl, fm = this.fm, world = this.world;
    const hdg = r.heading || 0, trk = r.track ?? hdg;
    const range = (ctl?.ndRange?.[fo ? 1 : 0] || 20) * NM;
    const ox = 256, oy = 420, R = 330, sc = R / range;
    g.textBaseline = 'middle';
    // header
    g.font = '18px Arial'; g.textAlign = 'left'; g.fillStyle = C.white;
    g.fillText(`GS${Math.round(r.gs || 0)}  TAS${Math.round(r.tas || 0)}`, 10, 18);
    const w = this.world?.wind || null;
    if (w?.speedKt != null) g.fillText(`${pad(w.dirDeg || 0, 3)}°/${Math.round(w.speedKt)}`, 10, 40);
    g.textAlign = 'center'; g.fillStyle = C.green; g.fillText('TRK', 200, 18);
    g.fillStyle = C.white; g.font = '22px Arial'; g.fillText(pad(trk, 3), 256, 18); g.font = '18px Arial'; g.fillStyle = C.green; g.fillText('MAG', 312, 18);
    // map symbols: airports / navaids / runways in range
    const P = fm.pos, rot = -hdg * DEG;
    const toScr = (x, z) => {
      const dx = x - P[0], dz = z - P[2];
      const ex = dx * Math.cos(rot) - dz * Math.sin(rot), ez = dx * Math.sin(rot) + dz * Math.cos(rot);
      return [ox + ex * sc, oy + ez * sc];
    };
    g.save();
    g.beginPath(); g.arc(ox, oy, R + 4, 0, 7); g.clip();
    g.lineWidth = 2;
    for (const a of world?.airports || []) {
      const [sx, sy] = toScr(a.x, a.z);
      if (Math.hypot(sx - ox, sy - oy) > R + 40) continue;
      for (const rw of a.runways || []) {
        const p0 = world.runwayStart?.(a, a.runways.indexOf(rw), 0, 0)?.pos, p1 = world.runwayStart?.(a, a.runways.indexOf(rw), 1, 0)?.pos;
        if (!p0 || !p1) continue;
        const [x0, y0] = toScr(p0[0], p0[2]), [x1, y1] = toScr(p1[0], p1[2]);
        g.strokeStyle = C.white; g.lineWidth = Math.max(2, 45 * sc); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
      g.strokeStyle = C.cyan; g.lineWidth = 2; g.beginPath(); g.arc(sx, sy, 8, 0, 7); g.stroke();
      g.fillStyle = C.cyan; g.font = '15px Arial'; g.textAlign = 'left'; g.fillText(a.id, sx + 11, sy + 10);
    }
    for (const n of world?.navaids || []) {
      if (n.type === 'ILS') continue;
      const [sx, sy] = toScr(n.x, n.z);
      if (Math.hypot(sx - ox, sy - oy) > R + 20) continue;
      g.strokeStyle = C.cyan; g.lineWidth = 2;
      g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g[i ? 'lineTo' : 'moveTo'](sx + 7 * Math.cos(a), sy + 7 * Math.sin(a)); } g.closePath(); g.stroke();
      g.fillStyle = C.cyan; g.font = '14px Arial'; g.fillText(n.id, sx + 10, sy - 8);
    }
    // ILS course line
    const nav = r.nav1;
    if (nav?.valid && nav.isLoc) {
      const ils = (world?.navaids || []).find((n) => n.type === 'ILS' && Math.abs((n.freq || 0) - (nav.freq || 0)) < 0.01);
      const th = ils?.threshold || (ils && [ils.x, 0, ils.z]);
      if (th) {
        const c = (ils.course || 0) * DEG, [x0, y0] = toScr(th[0], th[2]), [x1, y1] = toScr(th[0] - Math.sin(c) * 20 * NM, th[2] + Math.cos(c) * 20 * NM);
        g.strokeStyle = C.magenta; g.setLineDash([10, 8]); g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
      }
    }
    // route to the flight's destination (passenger missions)
    const dest = ctl?.dest;
    if (dest) {
      const [sx, sy] = toScr(dest.x, dest.z);
      g.strokeStyle = C.magenta; g.lineWidth = 3; g.beginPath(); g.moveTo(ox, oy); g.lineTo(sx, sy); g.stroke();
      g.fillStyle = C.magenta; g.beginPath(); g.moveTo(sx, sy - 9); g.lineTo(sx + 6, sy); g.lineTo(sx, sy + 9); g.lineTo(sx - 6, sy); g.closePath(); g.fill();
    }
    g.restore();
    // compass rose (arc)
    g.save(); g.translate(ox, oy);
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 2; g.font = '18px Arial'; g.textAlign = 'center';
    g.beginPath(); g.arc(0, 0, R, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85); g.stroke();
    for (let a = 0; a < 360; a += 5) {
      const ang = wrap180(a - hdg) * DEG;
      if (Math.abs(ang) > 0.85) continue;
      g.save(); g.rotate(ang); g.beginPath(); g.moveTo(0, -R); g.lineTo(0, a % 10 ? -R + 8 : -R + 14); g.stroke();
      if (a % 30 === 0) g.fillText(String(a / 10), 0, -R + 30);
      g.restore();
    }
    // range ring
    g.setLineDash([6, 8]); g.beginPath(); g.arc(0, 0, R / 2, -Math.PI / 2 - 0.85, -Math.PI / 2 + 0.85); g.stroke(); g.setLineDash([]);
    g.font = '15px Arial'; g.fillText(String(Math.round(range / NM / 2)), -R / 2 * Math.sin(0.85) - 14, -R / 2 * Math.cos(0.85));
    // track line + heading bug
    g.save(); g.rotate(wrap180(trk - hdg) * DEG); g.beginPath(); g.moveTo(0, -20); g.lineTo(0, -R); g.stroke(); g.restore();
    if (ctl) { g.save(); g.rotate(wrap180(ctl.mcp.hdg - hdg) * DEG); g.strokeStyle = C.magenta; g.lineWidth = 3; g.strokeRect(-10, -R - 10, 20, 10); g.restore(); }
    // aircraft
    g.strokeStyle = C.white; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -18); g.lineTo(0, 22); g.moveTo(-14, 0); g.lineTo(14, 0); g.moveTo(-7, 18); g.lineTo(7, 18); g.stroke();
    g.restore();
    // heading box
    g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(226, 30, 60, 0.1);
    g.beginPath(); g.moveTo(256, 30 + 52); g.lineTo(248, 30 + 44); g.lineTo(264, 30 + 44); g.closePath(); g.fillStyle = C.white; g.fill();
    // destination info
    if (dest) {
      const d = Math.hypot(dest.x - P[0], dest.z - P[2]) / NM;
      g.font = '18px Arial'; g.textAlign = 'right'; g.fillStyle = C.magenta; g.fillText(dest.id, 500, 18);
      g.fillStyle = C.white; g.fillText(`${d.toFixed(1)} NM`, 500, 40);
      const gs = r.gs || 0;
      if (gs > 50) { const eta = this._clock(d / gs * 3600); g.fillText(`${eta}z`, 500, 62); }
    }
    g.font = '16px Arial'; g.textAlign = 'left'; g.fillStyle = C.green; g.fillText(`MAP ${Math.round(range / NM)} NM`, 10, 498);
  }

  _clock(addS) {
    const h = ((this.world?.time ?? 10.5) + addS / 3600) % 24;
    return `${pad(Math.floor(h), 2)}${pad(Math.floor((h % 1) * 60), 2)}`;
  }

  // ---------------------------------------------------------------------------------------------- EICAS
  eicas(g, r) {
    const n1 = r.n1 || [0, 0], egt = r.itt || [0, 0], ff = r.fuelFlowPph || [0, 0];
    g.textBaseline = 'middle';
    const dial = (x, y, rad, val, max, red, txt, col = C.white, tgt = null) => {
      const a0 = Math.PI * 0.5, span = Math.PI * 1.15, f = clamp(val / max, 0, 1.1);
      g.fillStyle = '#4a4d52'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, rad, a0 + Math.PI / 2, a0 + Math.PI / 2 + span * f); g.closePath(); g.fill();
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rad, a0 + Math.PI / 2, a0 + Math.PI / 2 + span); g.stroke();
      const rr = a0 + Math.PI / 2 + span * clamp(red / max, 0, 1);
      g.strokeStyle = C.red; g.lineWidth = 4; g.beginPath(); g.moveTo(x + Math.cos(rr) * rad, y + Math.sin(rr) * rad); g.lineTo(x + Math.cos(rr) * (rad + 9), y + Math.sin(rr) * (rad + 9)); g.stroke();
      const a = a0 + Math.PI / 2 + span * f;
      g.strokeStyle = C.white; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); g.stroke();
      if (tgt != null) { const at = a0 + Math.PI / 2 + span * clamp(tgt / max, 0, 1); g.fillStyle = C.green; g.beginPath(); g.arc(x + Math.cos(at) * (rad + 6), y + Math.sin(at) * (rad + 6), 4, 0, 7); g.fill(); }
      g.strokeStyle = C.white; g.lineWidth = 1.5; g.strokeRect(x + 4, y - rad - 2, 66, 28);
      g.fillStyle = col; g.font = '22px Arial'; g.textAlign = 'right'; g.fillText(txt, x + 66, y - rad + 12);
    };
    const tgt = this.ctl?.at?.on ? this.ctl.at.n1Tgt : null;
    for (let i = 0; i < 2; i++) {
      dial(95 + i * 150, 105, 52, n1[i], 110, 104, (n1[i] || 0).toFixed(1), C.white, tgt);
      dial(95 + i * 150, 245, 44, egt[i], 1000, 950, String(Math.round(egt[i] || 0)));
    }
    g.font = '16px Arial'; g.textAlign = 'center'; g.fillStyle = C.cyan;
    g.fillText('N1', 170, 150); g.fillText('EGT', 170, 282);
    // reverser / start indications
    const rev = r.reverserPos || [0, 0];
    for (let i = 0; i < 2; i++) {
      if (rev[i] > 0.05) { g.fillStyle = rev[i] > 0.95 ? C.green : C.amber; g.font = 'bold 16px Arial'; g.fillText('REV', 95 + i * 150, 40); }
      if (r.engines?.[i]?.starter) { g.fillStyle = C.green; g.font = '15px Arial'; g.fillText('START VALVE', 95 + i * 150, 318); }
    }
    // N2 / FF
    g.font = '18px Arial'; g.fillStyle = C.white; g.textAlign = 'right';
    const n2 = r.n2 || [0, 0];
    for (let i = 0; i < 2; i++) {
      g.fillText((n2[i] || 0).toFixed(1), 110 + i * 150, 345);
      g.fillText(((ff[i] || 0) * 0.453592 / 1000).toFixed(2), 110 + i * 150, 372);
    }
    g.fillStyle = C.cyan; g.textAlign = 'center'; g.font = '15px Arial'; g.fillText('N2', 170, 345); g.fillText('FF', 170, 372);
    // right column: fuel, flaps, gear, TAT
    g.textAlign = 'left'; g.fillStyle = C.cyan; g.font = '16px Arial';
    g.fillText('TAT', 330, 22);
    g.fillStyle = C.white; g.fillText(`${Math.round((r.oat ?? 15) + ((r.mach || 0) ** 2) * 40)}c`, 370, 22);
    g.fillStyle = C.cyan; g.fillText('FUEL KG', 380, 60);
    const fkg = (r.fuelTotalLbs || 0) * 0.453592;
    g.fillStyle = fkg < 2000 ? C.amber : C.white; g.font = '24px Arial'; g.fillText(String(Math.round(fkg / 10) * 10), 380, 88);
    g.font = '15px Arial'; g.fillStyle = C.white;
    g.fillText(`L ${Math.round((r.fuelLeftLbs || 0) * 0.4536)}  R ${Math.round((r.fuelRightLbs || 0) * 0.4536)}`, 362, 112);
    // flap indicator
    const fd = r.flapDeg || 0;
    g.fillStyle = C.cyan; g.fillText('FLAPS', 370, 150);
    g.strokeStyle = C.white; g.lineWidth = 2; g.strokeRect(440, 140, 22, 170);
    g.fillStyle = '#4a4d52'; g.fillRect(441, 141, 20, 168 * fd / 40);
    g.fillStyle = C.green; g.font = '22px Arial'; g.textAlign = 'right'; g.fillText(fd < 0.5 ? 'UP' : String(Math.round(fd)), 430, 180);
    g.strokeStyle = C.white; g.beginPath(); const fy = 141 + 168 * fd / 40; g.moveTo(436, fy); g.lineTo(466, fy); g.stroke();
    const notch = this.fm.controls.flaps * 40;
    g.strokeStyle = C.magenta; g.beginPath(); g.moveTo(462, 141 + 168 * notch / 40); g.lineTo(472, 141 + 168 * notch / 40); g.stroke();
    // gear
    const gr = r.gear || {}, pos = gr.posEach || [gr.pos ?? 1, gr.pos ?? 1, gr.pos ?? 1];
    const boxes = [[400, 345], [360, 395], [440, 395]];
    [0, 1, 2].forEach((i) => {
      const p = pos[i] ?? 1, [x, y] = boxes[i];
      if (p < 0.02) { g.strokeStyle = C.white; g.lineWidth = 1; g.strokeRect(x - 30, y - 16, 60, 32); g.font = '16px Arial'; g.fillStyle = C.white; g.textAlign = 'center'; g.fillText('UP', x, y); return; }
      const down = p > 0.98;
      g.strokeStyle = down ? C.green : C.amber; g.lineWidth = 2; g.strokeRect(x - 30, y - 16, 60, 32);
      g.fillStyle = down ? C.green : C.amber; g.font = 'bold 16px Arial'; g.textAlign = 'center'; g.fillText(down ? 'DOWN' : 'TRANS', x, y);
    });
    g.font = '15px Arial'; g.fillStyle = C.cyan; g.textAlign = 'center'; g.fillText('GEAR', 400, 440);
    // alerts
    const al = [];
    if (r.speedbrake > 0.05 && !this.fm.onGround) al.push(['SPEEDBRAKE EXT', C.amber]);
    if (fkg < 1500) al.push(['LOW FUEL', C.amber]);
    if (r.gearHorn) al.push(['CONFIG', C.red]);
    if (r.engines?.some?.((e) => e && !e.running && !e.starter)) al.push(['ENG SHUTDOWN', C.amber]);
    al.slice(0, 3).forEach(([t, c], i) => { g.fillStyle = c; g.font = 'bold 17px Arial'; g.textAlign = 'left'; g.fillText(t, 14, 420 + i * 24); });
  }

  lowerDu(g, r) {
    g.textBaseline = 'middle';
    const n2 = r.n2 || [0, 0], oilP = r.oilPress || [0, 0], oilT = r.oilTempC || 0;
    const dial = (x, y, rad, f, txt) => {
      g.strokeStyle = C.white; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rad, Math.PI, Math.PI * 2.15); g.stroke();
      const a = Math.PI + Math.PI * 1.15 * clamp(f, 0, 1);
      g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); g.stroke();
      g.fillStyle = C.white; g.font = '20px Arial'; g.textAlign = 'center'; g.fillText(txt, x, y + 24);
    };
    for (let i = 0; i < 2; i++) {
      dial(130 + i * 250, 110, 52, (n2[i] || 0) / 105, (n2[i] || 0).toFixed(1));
      dial(130 + i * 250, 250, 42, (Array.isArray(oilP) ? oilP[i] : oilP) / 100, String(Math.round(Array.isArray(oilP) ? oilP[i] : oilP)));
      dial(130 + i * 250, 380, 42, (Array.isArray(oilT) ? oilT[i] : oilT) / 160, String(Math.round(Array.isArray(oilT) ? oilT[i] : oilT)));
    }
    g.fillStyle = C.cyan; g.font = '16px Arial'; g.textAlign = 'center';
    g.fillText('N2', 256, 110); g.fillText('OIL PRESS', 256, 250); g.fillText('OIL TEMP', 256, 380);
    g.fillStyle = C.white; g.fillText(`HYD ${Math.round(r.hydPress || 0)} PSI   ${r.genOnline?.[0] ? 'GEN 1' : ''} ${r.genOnline?.[1] ? 'GEN 2' : ''}`, 256, 480);
  }

  // ---------------------------------------------------------------------------------------------- CDU
  cdu(g, r, right, H) {
    const ctl = this.ctl, v = r.vSpeeds || {};
    g.textBaseline = 'middle'; g.font = '30px monospace';
    const line = (row, txt, col = C.white, align = 'left') => { g.fillStyle = col; g.textAlign = align; g.fillText(txt, align === 'left' ? 14 : align === 'right' ? 498 : 256, 26 + row * (H - 30) / 7); };
    const dest = ctl?.dest;
    if (right || !dest) {
      line(0, right ? 'TAKEOFF REF' : 'PERF INIT', C.white, 'center');
      const gw = ((this.fm.spec.mass || 62000) + (this.fm.massDelta || 0)) / 1000;
      line(1, `GW ${gw.toFixed(1)}`, C.white);
      line(1, `V1 ${v.v1 ?? 140}`, C.green, 'right');
      line(2, `FLAPS ${Math.round(this.ctl?.toFlaps ?? 5)}`, C.white);
      line(2, `VR ${v.vr ?? 145}`, C.green, 'right');
      line(3, `CG 22.0%`, C.white);
      line(3, `V2 ${v.v2 ?? 152}`, C.green, 'right');
      line(5, `VREF30 ${v.vref ?? 140}`, C.cyan);
      line(6, `FUEL ${Math.round((r.fuelTotalLbs || 0) * 0.4536)}`, C.white);
      return;
    }
    const P = this.fm.pos, d = Math.hypot(dest.x - P[0], dest.z - P[2]) / NM, gs = Math.max(r.gs || 0, 1);
    const burn = (r.fuelFlowPph || [0, 0]).reduce((a, b) => a + b, 0) * 0.4536 * (d / gs);
    line(0, `${ctl.flightNo || 'TEA'} PROGRESS`, C.white, 'center');
    line(1, `TO ${dest.id}`, C.magenta);
    line(1, `${d.toFixed(0)} NM`, C.white, 'right');
    line(2, `ETA ${this._clock(d / gs * 3600)}z`, C.white);
    line(3, `FUEL AT DEST`, C.cyan);
    line(4, `${Math.max(0, Math.round((r.fuelTotalLbs || 0) * 0.4536 - burn))} KG`, C.white);
    line(5, `CRZ ALT FL${pad((ctl.mcp?.alt || 0) / 100, 3)}`, C.white);
    line(6, `PAX ${ctl.pax ?? 0}`, C.green);
  }

  isfd(g, r) {
    const pitch = r.pitch || 0, bank = r.bank || 0;
    g.save(); g.translate(256, 256); g.rotate(-bank * DEG);
    g.fillStyle = C.sky; g.fillRect(-400, -800 + pitch * 9, 800, 800);
    g.fillStyle = C.gnd; g.fillRect(-400, pitch * 9, 800, 800);
    g.strokeStyle = C.white; g.lineWidth = 3;
    for (const p of [-20, -10, 10, 20]) { g.beginPath(); g.moveTo(-50, (pitch - p) * 9); g.lineTo(50, (pitch - p) * 9); g.stroke(); }
    g.restore();
    g.fillStyle = C.amber; g.fillRect(160, 250, 70, 12); g.fillRect(282, 250, 70, 12); g.fillRect(250, 250, 12, 12);
    this._box(g, 4, 230, 110, 52, String(Math.round(r.ias || 0)), 40);
    this._box(g, 382, 230, 126, 52, String(Math.round(r.altitude || 0)), 34);
    g.fillStyle = C.white; g.font = '30px Arial'; g.textAlign = 'center'; g.fillText(pad(r.heading || 0, 3), 256, 470);
  }

  rmi(g, r) {
    const hdg = r.heading || 0;
    g.save(); g.translate(256, 256);
    g.strokeStyle = C.white; g.fillStyle = C.white; g.lineWidth = 4; g.font = '34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let a = 0; a < 360; a += 10) {
      g.save(); g.rotate((a - hdg) * DEG);
      g.beginPath(); g.moveTo(0, -220); g.lineTo(0, a % 30 ? -200 : -185); g.stroke();
      if (a % 30 === 0) g.fillText(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : String(a / 10), 0, -150);
      g.restore();
    }
    g.restore();
    g.fillStyle = C.amber; g.beginPath(); g.moveTo(256, 20); g.lineTo(240, 0); g.lineTo(272, 0); g.closePath(); g.fill();
  }

  // ---------------------------------------------------------------------------------------------- MCP windows
  drawMcp(powered) {
    const { g, cv, tex } = this.mcp, ctl = this.ctl;
    g.fillStyle = '#050505'; g.fillRect(0, 0, cv.width, cv.height);
    if (powered && ctl) {
      const m = ctl.mcp, wpx = cv.width / MCP_WIN.length;
      const vals = {
        crsL: pad(this.sys.state.nav1?.obs ?? 0, 3), ias: m.mach ? (m.spd / 600).toFixed(2).slice(1) : String(Math.round(m.spd)),
        hdg: pad(m.hdg, 3), alt: String(m.alt), vs: ctl.vsMode ? `${m.vs > 0 ? '+' : ''}${m.vs}` : '', crsR: pad(this.sys.state.nav2?.obs ?? 0, 3),
      };
      g.font = 'bold 46px "Consolas", monospace'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillStyle = '#e8e2d0';
      MCP_WIN.forEach(([n], i) => g.fillText(vals[n], (i + 1) * wpx - 10, 34));
    }
    tex.needsUpdate = true;
  }
}
