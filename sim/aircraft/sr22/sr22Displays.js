// Cirrus SR22 displays, laid out like the Garmin "Cirrus Perspective" pair (own drawing): PFD (attitude, tapes, HSI, inset
// map, softkeys), MFD (moving map or engine page + engine strip, softkeys), the two small screens of the standby display.
// Drawing helpers, terrain raster and redraw budget come from SF50Displays. Softkeys: keys[screen][0..11] = { t, on, act }.
import * as THREE from 'three';
import { SF50Displays } from '../sf50/sf50Displays.js';

const DEG = Math.PI / 180, NM = 1852, FT = 3.28084;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const w360 = (a) => ((a % 360) + 360) % 360, w180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const d3 = (a) => String(Math.round(w360(a)) || 360).padStart(3, '0');
const C = { w: '#f2f4f5', c: '#35e0f0', g: '#33e060', m: '#ff4df2', y: '#ffd93a', r: '#ff3b30', d: '#8d959b', bg: '#04070a', box: 'rgba(8,11,14,.78)', line: '#3b444b' };
const font = (px, b = 0) => `${b ? '600 ' : ''}${px}px "Roboto Condensed","Arial Narrow",Arial,sans-serif`;
const RANGES = [2.5, 5, 10, 20, 40, 80, 160];
const W = 1024, H = 766, KEY = 28; // softkey row height
const CYL = [[-9, 14], [6, -8], [-3, 5], [12, -16], [-12, 9], [4, -4]]; // CHT / EGT spread of the six cylinders, F

export class SR22Displays extends SF50Displays {
  constructor(o) {
    super(o);
    for (const s of [this.stby, ...this.gtc]) s.tex.dispose();
    this.gtc = [];
    const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const tex = new THREE.CanvasTexture(cv); Object.assign(tex, { colorSpace: THREE.SRGBColorSpace, flipY: false, anisotropy: o.aniso || 8, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); return { cv, g: cv.getContext('2d'), tex, W: w, H: h, last: -9 }; };
    this.pfd = mk(W, H); this.mfd = mk(W, H); this.stby = mk(512, 194);
    this.inset = false; this.page = 'map'; this.clean = 0; this.topo = true; this.showAlerts = false; this.timer = 0; this.timing = false; this.leanMax = 0;
    const s = this.sys, st = () => s.state, none = { t: '' };
    this.keys = [[
      none, { t: 'INSET', on: () => this.inset, act: () => { this.inset = !this.inset; } }, none,
      { t: 'NAV1⇄', act: () => s.press('nav1.swap') },
      { t: 'OBS', act: () => { const n = this.r?.nav1; if (n?.valid && !n.isLoc && n.bearing != null) s.set('nav1.obs', w360(n.bearing)); } },
      { t: 'STD', on: () => Math.abs(st().altimeter.baro - 29.92) < 0.005, act: () => s.set('altimeter.baro', 29.92) },
      none, { t: 'XPDR', on: () => st().xpdr.mode === 'ALT', act: () => { const M = ['OFF', 'SBY', 'ON', 'ALT']; s.set('xpdr.mode', M[(M.indexOf(st().xpdr.mode) + 1) % 4]); } },
      { t: 'IDENT', on: () => !!this.r?.xpdr?.ident, act: () => s.press('xpdr.ident') },
      { t: 'TMR', on: () => this.timing, act: () => { if (this.timing) this.timing = false; else if (this.timer > 0) this.timer = 0; else this.timing = true; } },
      none, { t: 'ALERTS', on: () => this.showAlerts, act: () => { this.showAlerts = !this.showAlerts; } },
    ], [
      none, { t: 'ENGINE', on: () => this.page === 'engine', act: () => { this.page = 'engine'; } }, { t: 'MAP', on: () => this.page === 'map', act: () => { this.page = 'map'; } }, none,
      { t: 'LEAN', on: () => this.leanMax > 0, act: () => { this.page = 'engine'; this.leanMax = this.leanMax ? 0 : 1; } }, none,
      { t: 'TOPO', on: () => this.topo, act: () => { this.topo = !this.topo; } }, { t: 'DCLTR', on: () => this.clean > 0, act: () => { this.clean = (this.clean + 1) % 3; } }, none,
      { t: 'RNG −', act: () => { this.range = Math.max(0, this.range - 1); } }, { t: 'RNG +', act: () => { this.range = Math.min(RANGES.length - 1, this.range + 1); } }, none,
    ]];
    this.pressed = [-1, -1]; this.pressT = [0, 0];
  }

  key(scr, i) { const k = this.keys[scr][i]; if (!k?.act) return; k.act(); this.pressed[scr] = i; this.pressT[scr] = this.t; (scr ? this.mfd : this.pfd).last = -9; }

  update(dt, r) {
    if (!r) return;
    this.r = r; this.t += dt; if (this.timing) this.timer += dt;
    const k = Math.min(1, dt * 2);
    this.dIas = (this.dIas || 0) + ((r.ias - (this._i ?? r.ias)) / Math.max(dt, 1e-3) - (this.dIas || 0)) * k; this._i = r.ias;
    if (this.leanMax) this.leanMax = Math.max(this.leanMax, r.egt || 1);
    let best = null, late = 0;
    for (const s of [[this.pfd, 0.045, () => this.drawPFD(r)], [this.mfd, 0.2, () => this.drawMFD(r)], [this.stby, 0.07, () => this.drawSTBY(r)]]) { const o = (this.t - s[0].last) / s[1]; if (o > 1 && o > late) { late = o; best = s; } }
    if (best) { best[2](); best[0].last = this.t; best[0].tex.needsUpdate = true; }
    if (r.avionicsPowered && this.topo) this._terrain();
  }

  _box(g, x, y, w, h, t, col, px = 24, al = 'center') { g.fillStyle = '#05080a'; g.strokeStyle = '#cfd4d7'; g.lineWidth = 1.5; g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); g.fillStyle = col; g.font = font(px, 1); g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, al === 'center' ? x + w / 2 : al === 'right' ? x + w - 6 : x + 6, y + h / 2 + 1); }

  _softkeys(g, scr) {
    const c = W / 12, y = H - KEY; g.fillStyle = '#0a0d10'; g.fillRect(0, y, W, KEY); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(17, 1);
    this.keys[scr].forEach((k, i) => { g.fillStyle = C.line; g.fillRect(i * c, y, 1, KEY); if (!k.t) return; const hit = this.pressed[scr] === i && this.t - this.pressT[scr] < 0.3, on = hit || k.on?.(); if (on) { g.fillStyle = '#d7dde0'; g.fillRect(i * c + 2, y + 2, c - 4, KEY - 4); } g.fillStyle = on ? '#0a0d10' : C.w; g.fillText(k.t, (i + 0.5) * c, y + KEY / 2 + 1); });
  }

  // radio bars: the PFD and MFD share NAV (left) and COM (right)
  _radios(g, r, h) {
    const st = this.sys.state; g.fillStyle = '#0a0e11'; g.fillRect(0, 0, W, h); g.fillStyle = C.line; g.fillRect(0, h - 1, W, 1); g.fillRect(250, 0, 1, h); g.fillRect(W - 262, 0, 1, h); g.fillRect(250, h / 2, W - 512, 1); g.textBaseline = 'middle';
    [['nav1', 'nav2', 2, 8, 12], ['com1', 'com2', 3, W - 254, W - 250]].forEach(([a, b, d, x]) => [a, b].forEach((k, i) => { const y = h * (0.27 + i * 0.48), K = k.toUpperCase(); g.textAlign = 'left'; g.font = font(17, 1); g.fillStyle = C.d; g.fillText(K, x, y); g.font = font(21, 1); g.fillStyle = i === 0 ? C.c : C.w; g.fillText(st[k].standby.toFixed(d), x + 50, y); g.fillStyle = C.w; g.fillText('↔', x + 124, y); g.fillStyle = r.avionicsPowered ? C.g : C.d; g.fillText(st[k].active.toFixed(d), x + 152, y); }));
  }

  drawPFD(r) {
    const { g } = this.pfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    if (!r.powered) return;
    const top = 62, X = 512, cy = 290, v = r.vSpeeds || {}, ppd = 12;
    this._attitude(g, 0, top, W, H - top - KEY, r, ppd, cy);
    this._roll(g, X, cy, 186, r);
    if (r.ap?.on) { const f = this._fd(r), b = clamp(f[0] - r.bank, -25, 25), p = clamp(f[1] - r.pitch, -8, 8); g.save(); g.translate(X, cy - p * ppd); g.rotate(b * DEG); g.fillStyle = 'rgba(255,77,242,.85)'; g.beginPath(); for (const s of [-1, 1]) { g.moveTo(0, -4); g.lineTo(s * 96, 28); g.lineTo(s * 96, 37); g.lineTo(0, 7); } g.fill(); g.restore(); }
    g.fillStyle = '#ffe100'; g.strokeStyle = '#000'; g.lineWidth = 1; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X, cy); g.lineTo(X + s * 86, cy + 35); g.lineTo(X + s * 50, cy + 35); g.closePath(); g.fill(); g.stroke(); g.fillRect(X + s * 168 - 24, cy - 4, 48, 8); g.strokeRect(X + s * 168 - 24, cy - 4, 48, 8); }
    // airspeed tape
    const ax = 166, aw = 92, ay = 108, ah = 364, per = 3.7, ac = ay + ah / 2, ias = Math.max(0, r.ias), vfe = v.vfe || [], vne = v.vmo ?? 200, vno = v.vno ?? 177;
    this._tape(g, ax, ay, aw, ah, ias, per, 20, 10, false);
    const band = (a, b, col, wd = 7) => { const y1 = clamp(ac - (b - ias) * per, ay, ay + ah), y2 = clamp(ac - (a - ias) * per, ay, ay + ah); if (y2 > y1) { g.fillStyle = col; g.fillRect(ax + aw - wd, y1, wd, y2 - y1); } };
    band(20, v.vs0 ?? 60, C.r); band(v.vs0 ?? 60, vfe[2] ?? 104, '#fff', 4); band(v.vs ?? 70, vno, C.g, 5); band(vno, vne, C.y); band(vne, 600, C.r);
    g.font = font(17, 1); g.textAlign = 'left'; g.textBaseline = 'middle'; for (const [n, q] of [['R', v.vr], ['X', v.vx], ['G', v.vg], ['Y', v.vy]]) { const yy = ac - (q - ias) * per; if (q && yy > ay + 8 && yy < ay + ah - 8) { g.fillStyle = C.box; g.fillRect(ax + aw + 2, yy - 10, 18, 20); g.fillStyle = C.c; g.fillText(n, ax + aw + 6, yy + 1); } }
    const tr = clamp((this.dIas || 0) * 6, -40, 40); g.fillStyle = C.m; g.fillRect(ax + aw + 1, tr > 0 ? ac - tr * per : ac, 4, Math.abs(tr * per));
    this._box(g, ax + 2, ac - 25, 74, 50, r.ias < 20 ? '---' : Math.round(ias), ias > vne || r.stallWarning ? C.r : ias > vno ? C.y : C.w, 36);
    this._box(g, ax, ay + ah, aw, 28, `TAS ${Math.round(r.tas)}`, C.w, 19); this._box(g, ax, ay - 30, aw, 28, `GS ${Math.round(r.gs)}`, C.m, 19);
    // altitude tape and vertical speed
    const lx = 766, lw = 116, alt = r.altitude, pa = 0.38; this._tape(g, lx, ay, lw, ah, alt, pa, 100, 20, true);
    const by = clamp(ac - (st.ap.altTarget - alt) * pa, ay, ay + ah); g.fillStyle = C.c; g.beginPath(); g.moveTo(lx, by); g.lineTo(lx + 9, by - 9); g.lineTo(lx + 9, by - 17); g.lineTo(lx - 3, by - 17); g.lineTo(lx - 3, by + 17); g.lineTo(lx + 9, by + 17); g.lineTo(lx + 9, by + 9); g.fill();
    const gy = clamp(ac + r.agl * FT * pa, ay, ay + ah); if (gy < ay + ah) { g.fillStyle = 'rgba(150,100,40,.75)'; g.fillRect(lx, gy, lw, ay + ah - gy); }
    this._box(g, lx + 10, ac - 25, lw - 8, 50, String(Math.round(alt / 10) * 10), C.w, 34, 'right'); this._box(g, lx, ay - 32, lw, 30, st.ap.altTarget + ' FT', C.c, 22); this._box(g, lx, ay + ah, lw, 28, `${st.altimeter.baro.toFixed(2)} IN`, C.c, 21);
    const vx = lx + lw + 2, vv = clamp(r.vsi, -2000, 2000), vh = ah / 2 - 24, vy = ac - (vv / 2000) * vh; g.fillStyle = 'rgba(10,14,18,.5)'; g.fillRect(vx, ay + 16, 46, ah - 32); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2; g.font = font(16); g.textAlign = 'left';
    for (const q of [500, 1000, 1500, 2000]) for (const s of [-1, 1]) { const yy = ac - ((s * q) / 2000) * vh; g.beginPath(); g.moveTo(vx, yy); g.lineTo(vx + (q % 1000 ? 6 : 11), yy); g.stroke(); if (q % 1000 === 0) g.fillText(q / 1000, vx + 15, yy + 1); }
    g.fillStyle = '#05080a'; g.beginPath(); g.moveTo(vx, vy); g.lineTo(vx + 12, vy - 13); g.lineTo(vx + 70, vy - 13); g.lineTo(vx + 70, vy + 13); g.lineTo(vx + 12, vy + 13); g.closePath(); g.fill(); g.stroke(); g.fillStyle = C.w; g.font = font(19, 1); g.textAlign = 'right'; g.fillText(Math.abs(r.vsi) < 50 ? '0' : Math.round(r.vsi / 50) * 50, vx + 67, vy + 1);
    // HSI
    const hy = 610, hr = 112, hdg = r.heading, n1 = r.nav1 || {}; g.save(); g.fillStyle = 'rgba(8,11,14,.62)'; g.beginPath(); g.arc(X, hy, hr + 6, 0, 7); g.fill(); g.translate(X, hy); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2;
    for (let a = 0; a < 360; a += 10) { const q = (a - hdg - 90) * DEG, l = a % 30 ? 8 : 13; g.beginPath(); g.moveTo(Math.cos(q) * hr, Math.sin(q) * hr); g.lineTo(Math.cos(q) * (hr - l), Math.sin(q) * (hr - l)); g.stroke(); if (a % 30 === 0) { g.save(); g.rotate((a - hdg) * DEG); g.font = font(21, 1); g.textAlign = 'center'; g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] || a / 10, 0, -hr + 26); g.restore(); } }
    g.save(); g.rotate((st.ap.hdgBug - hdg) * DEG); g.fillStyle = C.c; g.beginPath(); g.moveTo(-13, -hr - 2); g.lineTo(-13, -hr + 9); g.lineTo(-5, -hr + 9); g.lineTo(0, -hr + 1); g.lineTo(5, -hr + 9); g.lineTo(13, -hr + 9); g.lineTo(13, -hr - 2); g.fill(); g.restore();
    const crs = n1.isLoc ? n1.course : st.nav1.obs; g.save(); g.rotate((crs - hdg) * DEG); g.strokeStyle = g.fillStyle = C.g; g.lineWidth = 4; g.beginPath(); g.moveTo(0, 80); g.lineTo(0, 46); g.moveTo(0, -46); g.lineTo(0, -70); g.stroke(); g.beginPath(); g.moveTo(0, -85); g.lineTo(-9, -66); g.lineTo(9, -66); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; for (const s of [-2, -1, 1, 2]) { g.beginPath(); g.arc(s * 26, 0, 3.5, 0, 7); g.stroke(); }
    if (n1.valid) { const o = (n1.cdi || 0) * 52; g.strokeStyle = C.g; g.lineWidth = 4; g.beginPath(); g.moveTo(o, -42); g.lineTo(o, 42); g.stroke(); if (!n1.isLoc && n1.toFrom !== 'OFF') { const s = n1.toFrom === 'TO' ? -1 : 1; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, s * 34); g.lineTo(-9, s * 20); g.lineTo(9, s * 20); g.fill(); } } g.restore();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -13); g.lineTo(3, -3); g.lineTo(15, 4); g.lineTo(3, 3); g.lineTo(6, 12); g.lineTo(-6, 12); g.lineTo(-3, 3); g.lineTo(-15, 4); g.lineTo(-3, -3); g.fill();
    const tt = clamp((r.turnRate || 0) * 6, -24, 24); g.strokeStyle = C.m; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, hr + 4, -90 * DEG + Math.min(0, tt) * DEG, -90 * DEG + Math.max(0, tt) * DEG); g.stroke(); g.restore();
    this._box(g, X - 36, hy - hr - 36, 72, 28, d3(hdg) + '°', C.w, 23); this._box(g, X - 216, hy - hr - 10, 90, 26, 'HDG ' + d3(st.ap.hdgBug), C.c, 19); this._box(g, X + 128, hy - hr - 10, 90, 26, 'CRS ' + d3(crs), C.g, 19);
    if (n1.gsValid) { const gx = lx - 26; g.fillStyle = 'rgba(10,14,18,.6)'; g.fillRect(gx, ac - 90, 20, 180); g.strokeStyle = '#fff'; for (const s of [-2, -1, 1, 2]) { g.beginPath(); g.arc(gx + 10, ac + s * 38, 4, 0, 7); g.stroke(); } g.fillStyle = C.g; g.beginPath(); const q = ac - n1.gs * 76; g.moveTo(gx + 10, q - 10); g.lineTo(gx + 18, q); g.lineTo(gx + 10, q + 10); g.lineTo(gx + 2, q); g.fill(); }
    // lower left: inset map or wind and temperature; lower right: data, alerts
    const yb = H - KEY, bx = (x, y, w, h) => { g.fillStyle = C.box; g.fillRect(x, y, w, h); }, tx = (t, x, y, col = C.w, px = 19) => { g.fillStyle = col; g.font = font(px, 1); g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(t, x, y); };
    if (this.inset && r.avionicsPowered) { this._map(g, r, 0, yb - 244, 262, 244, 106, true); g.strokeStyle = '#cfd4d7'; g.lineWidth = 1.5; g.strokeRect(1, yb - 243, 261, 242); } else {
      bx(0, yb - 96, 262, 96); const wn = this._wind(r); tx(`OAT ${Math.round(r.oat)}°C`, 10, yb - 78); tx(wn ? `RÜZGÂR ${d3(wn[0])}° / ${Math.round(wn[1])} kt` : 'RÜZGÂR ---', 10, yb - 50); tx(`NAV1 ${n1.ident || '---'}  ${n1.dme != null ? n1.dme.toFixed(1) + ' NM' : n1.valid ? (n1.distance / NM).toFixed(1) + ' NM' : ''}`, 10, yb - 20, C.g);
    }
    bx(762, yb - 96, 262, 96); if (r.gps?.valid) tx(`${r.gps.id}  ${r.gps.dist.toFixed(1)} NM  ${d3(r.gps.brg)}°`, 772, yb - 78, C.m);
    tx(`XPDR ${st.xpdr.code} ${st.xpdr.mode}${r.xpdr?.ident ? ' ID' : ''}`, 772, yb - 50, st.xpdr.mode === 'ALT' && r.avionicsPowered ? C.g : C.w); const tm = Math.floor(this.timer); tx(`TMR ${String(Math.floor(tm / 3600)).padStart(2, '0')}:${String(Math.floor(tm / 60) % 60).padStart(2, '0')}:${String(tm % 60).padStart(2, '0')}`, 772, yb - 20);
    const al = this.alerts(r), n = this.showAlerts ? 8 : 4; al.slice(0, n).forEach(([t, k], i) => { const y = yb - 114 - i * 26; if (this.showAlerts || k > 0) { g.fillStyle = k > 1 ? C.r : 'rgba(8,11,14,.85)'; g.fillRect(886, y - 12, 138, 24); g.fillStyle = k > 1 ? '#fff' : k ? C.y : C.w; g.font = font(18, 1); g.textAlign = 'right'; g.fillText(t, 1016, y + 1); } });
    // engine power bar on the left edge (percent power), always in view
    bx(0, ay, 74, 210); tx('% GÜÇ', 8, ay + 16, C.d, 16); g.fillStyle = '#20272c'; g.fillRect(28, ay + 30, 16, 140); const pp = clamp((r.pctPower || 0) / 100, 0, 1.05); g.fillStyle = C.g; g.fillRect(28, ay + 170 - 140 * Math.min(1, pp), 16, 140 * Math.min(1, pp)); g.textAlign = 'center'; g.fillStyle = C.w; g.font = font(24, 1); g.fillText(Math.round(r.pctPower || 0), 37, ay + 192);
    // top: radios and autopilot modes
    this._radios(g, r, top); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(21, 1);
    if (r.gps?.valid) { g.fillStyle = C.m; g.fillText(`→ ${r.gps.id}   DIS ${r.gps.dist.toFixed(1)}   BRG ${d3(r.gps.brg)}°`, 506, 17); }
    if (r.ap?.on) { g.fillStyle = C.g; g.fillText(r.ap.lateral, 320, 47); g.fillText('AP', 420, 47); g.fillText('YD', 470, 47); g.fillText(r.ap.vertical + (r.ap.vertical === 'VS' ? ` ${r.ap.vsTarget} FPM` : ''), 610, 47); g.fillStyle = '#fff'; g.font = font(16); g.fillText((r.ap.armed || []).join(' '), 716, 47); } else { g.fillStyle = r.ap?.disconnectAlert ? C.y : C.d; g.fillText(r.ap?.disconnectAlert ? 'AP OFF' : 'AP KAPALI', 506, 47); }
    if (r.stallWarning) { g.fillStyle = C.r; g.fillRect(X - 62, cy - 124, 124, 32); g.fillStyle = '#fff'; g.font = font(25, 1); g.fillText('STALL', X, cy - 107); }
    if (!r.avionicsPowered) { g.fillStyle = 'rgba(4,7,10,.9)'; g.fillRect(X - 170, cy + 66, 340, 34); g.fillStyle = C.y; g.font = font(21, 1); g.fillText('AVIONICS OFF', X, cy + 84); }
    this._softkeys(g, 0);
  }

  alerts(r) {
    const a = r.annunciators || {}, st = this.sys.state, out = [], q = (c, t, k) => c && out.push([t, k]), run = r.engineRunning;
    q(r.caps, 'CAPS', 2); q(run && a.oilPress, 'OIL PRESS', 2); q(a.overspeed, 'OVERSPEED', 2); q((r.cht || 0) > 460, 'CHT', 2); q(!run, 'ENGINE OFF', 1); q(a.gen1, 'ALT 1', 1); q(a.gen2, 'ALT 2', 1); q(a.lowVolts, 'M BUS 1', 1); q(a.fuelImbalance, 'FUEL IMBAL', 1); q(a.lowFuelL || a.lowFuelR, 'FUEL QTY', 1); q(!st.pitotHeat && r.oat < 5, 'PITOT HEAT', 1); q(this.fm.controls.parkingBrake, 'PARK BRAKE', 0); q(st.engine.pump, 'BOOST PUMP', 0);
    return out;
  }

  // heading-up moving map in a rectangle; R = compass radius in px
  _map(g, r, x0, y0, w, h, R, small) {
    const st = this.sys.state, cx = x0 + w / 2, cy = small ? y0 + h / 2 + 6 : y0 + h / 2 + 26, rng = RANGES[this.range], ppm = R / (rng * NM), P = this.fm.pos, hd = r.trueHeading * DEG;
    g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip(); g.fillStyle = this.topo ? '#123258' : '#05080b'; g.fillRect(x0, y0, w, h); g.save(); g.translate(cx, cy); g.rotate(-hd);
    const S = this.mapS; if (this.topo && S.ready) { const s = S.span * ppm; g.drawImage(this.map, (S.cx - P[0]) * ppm - s / 2, (S.cz - P[2]) * ppm - s / 2, s, s); }
    const at = (x, z) => [(x - P[0]) * ppm, (z - P[2]) * ppm], lim = Math.max(w, h) * 0.9, label = (x, y, t, col, px) => { g.save(); g.translate(x, y); g.rotate(hd); g.font = font(px, 1); g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(t, 11, 0); g.fillStyle = col; g.fillText(t, 11, 0); g.restore(); };
    for (const a of this.world?.airports || []) { const [x, y] = at(a.x, a.z); if (Math.hypot(x, y) > lim) continue; g.strokeStyle = '#e9edf0'; for (const q of a.runways || []) { const [u, v] = at(q.x ?? a.x, q.z ?? a.z), t = q.heading * DEG, L = (q.length / 2) * ppm; if (L < 4) continue; g.lineWidth = Math.max(2.5, (q.width || 30) * ppm); g.beginPath(); g.moveTo(u - Math.sin(t) * L, v + Math.cos(t) * L); g.lineTo(u + Math.sin(t) * L, v - Math.cos(t) * L); g.stroke(); } g.strokeStyle = C.c; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); if (this.clean < 2) label(x, y, a.id, C.c, small ? 14 : 18); }
    if (this.clean < 1) for (const q of this.world?.navaids || []) { if (!/VOR|NDB/.test(q.type || '')) continue; const [x, y] = at(q.x, q.z); if (Math.hypot(x, y) > lim) continue; g.strokeStyle = /VOR/.test(q.type) ? '#7fe08d' : '#d78be0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; g[i ? 'lineTo' : 'moveTo'](x + 7 * Math.cos(a), y + 7 * Math.sin(a)); } g.closePath(); g.stroke(); if (rng <= 40 && !small) label(x, y, q.id || '', '#9fe8aa', 15); }
    if (r.gps?.valid) { const b = r.gps.brg * DEG, d = r.gps.dist * NM * ppm; g.strokeStyle = C.m; g.lineWidth = small ? 2 : 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(b) * d, -Math.cos(b) * d); g.stroke(); }
    g.restore(); g.translate(cx, cy); g.strokeStyle = g.fillStyle = '#e4e8ea'; g.lineWidth = 1.6;
    if (!small) { g.beginPath(); g.arc(0, 0, R, 0, 7); g.stroke(); g.setLineDash([5, 7]); g.beginPath(); g.arc(0, 0, R / 2, 0, 7); g.stroke(); g.setLineDash([]); for (let a = 0; a < 360; a += 10) { g.save(); g.rotate(a * DEG - r.heading * DEG); g.beginPath(); g.moveTo(0, -R); g.lineTo(0, -R + (a % 30 ? 7 : 13)); g.stroke(); if (a % 30 === 0) { g.font = font(18, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] || a / 10, 0, -R + 26); } g.restore(); } g.save(); g.rotate((st.ap.hdgBug - r.heading) * DEG); g.fillStyle = C.c; g.fillRect(-10, -R - 6, 20, 6); g.restore(); }
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.beginPath(); [[0, -20], [4, -5], [21, 2], [21, 6], [4, 5], [3, 14], [9, 18], [-9, 18], [-3, 14], [-4, 5], [-21, 6], [-21, 2], [-4, -5]].forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * (small ? 0.7 : 1), y * (small ? 0.7 : 1))); g.closePath(); g.fill(); g.stroke(); g.restore();
    const tag = (x, y, tw, t, col) => { g.fillStyle = C.box; g.fillRect(x, y, tw, 26); g.fillStyle = col; g.font = font(18, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x + tw / 2, y + 14); };
    if (small) tag(x0 + w - 74, y0 + h - 28, 70, `${rng} NM`, C.w); else { tag(cx - 30, cy - R - 33, 60, d3(r.heading) + '°', C.w); tag(x0 + w - 92, y0 + h - 34, 84, `${rng} NM`, C.w); tag(x0 + 8, y0 + h - 34, 120, 'HDG UP', C.w); if (r.gps?.valid) tag(x0 + 8, y0 + 8, 214, `${r.gps.id}  ${r.gps.dist.toFixed(1)} NM  ${r.gps.eteText || ''}`, C.m); }
  }

  drawMFD(r) {
    const { g } = this.mfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H); if (!r.powered) return;
    const E = 226, top = 62, yb = H - KEY;
    if (!r.avionicsPowered) { g.fillStyle = C.d; g.font = font(26, 1); g.textAlign = 'center'; g.fillText('AVIONICS OFF', E + (W - E) / 2, H / 2); } else if (this.page === 'engine') this._engine(g, r, E, top, W - E, yb - top); else this._map(g, r, E, top, W - E, yb - top, 272, false);
    // engine strip
    g.fillStyle = '#070b0e'; g.fillRect(0, top, E, yb - top); g.fillStyle = C.line; g.fillRect(E - 2, top, 2, yb - top); g.textBaseline = 'middle';
    const arc = (y, t, val, max, red, dg, g0, g1) => { const x = 74, R = 54, a0 = 150 * DEG, a1 = 390 * DEG, f = (q) => a0 + clamp(q / max, 0, 1) * (a1 - a0); g.lineWidth = 8; g.strokeStyle = '#2a3238'; g.beginPath(); g.arc(x, y, R, a0, a1); g.stroke(); g.strokeStyle = C.g; g.beginPath(); g.arc(x, y, R, f(g0), f(g1)); g.stroke(); if (red) { g.strokeStyle = C.r; g.beginPath(); g.arc(x, y, R, f(red), f(red) + 0.05); g.stroke(); } const q = f(val); g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(x + Math.cos(q) * 14, y + Math.sin(q) * 14); g.lineTo(x + Math.cos(q) * (R + 3), y + Math.sin(q) * (R + 3)); g.stroke(); g.fillStyle = red && val > red * 1.01 ? C.r : C.w; g.font = font(28, 1); g.textAlign = 'right'; g.fillText(val.toFixed(dg), E - 14, y + 2); g.fillStyle = C.d; g.font = font(16, 1); g.fillText(t, E - 14, y - 24); };
    arc(top + 66, '% GÜÇ', r.pctPower || 0, 100, 0, 0, 20, 100); arc(top + 176, 'RPM', Math.round(r.rpm / 10) * 10, 3000, 2700, 0, 500, 2700); arc(top + 286, 'MAN IN', r.map || 0, 35, 0, 1, 15, 29.6);
    const row = (y, a, b, col = C.w) => { g.font = font(18, 1); g.textAlign = 'left'; g.fillStyle = C.d; g.fillText(a, 12, y); g.textAlign = 'right'; g.fillStyle = col; g.fillText(b, E - 14, y); }, hr = (y) => { g.fillStyle = C.line; g.fillRect(10, y, E - 22, 1); }, run = r.engineRunning;
    let y = top + 348; hr(y); const op = +r.oilPress, ot = +r.oilTemp; row(y + 20, 'FFLOW GPH', (+r.fuelFlow).toFixed(1), C.g); row(y + 44, 'OIL PSI', Math.round(op), run && op < 30 ? C.r : C.g); row(y + 68, 'OIL °F', Math.round(ot), ot > 240 ? C.r : ot < 100 ? C.w : C.g); row(y + 92, 'CHT °F', Math.round(r.cht), r.cht > 460 ? C.r : r.cht > 420 ? C.y : C.g); row(y + 116, 'EGT °F', Math.round(r.egt));
    y += 134; hr(y); const cap = (r.fuelCapGal || 92) / 2; [[40, r.fuelLeft, 'L'], [136, r.fuelRight, 'R']].forEach(([x, q, n], i) => { const low = q < 14, h = 62 * clamp(q / cap, 0, 1), sel = st.fuel.selector === (i ? 'RIGHT' : 'LEFT'); g.fillStyle = '#20272c'; g.fillRect(x - 9, y + 12, 16, 62); g.fillStyle = low ? C.y : C.g; g.fillRect(x - 9, y + 74 - h, 16, h); g.textAlign = 'left'; g.font = font(22, 1); g.fillStyle = low ? C.y : C.w; g.fillText(Math.round(q), x + 14, y + 38); g.font = font(16, 1); g.fillStyle = sel ? C.c : C.d; g.fillText(sel ? n + ' ◄' : n, x + 14, y + 62); }); row(y + 90, 'GAL USED', this._used(r).toFixed(1));
    y += 104; hr(y); row(y + 18, 'VOLT', r.volts.toFixed(1), r.volts < 24.5 ? C.y : C.g); row(y + 40, 'BATT A', Math.round(r.amps)); row(y + 62, 'FLAP', ['UP', '50 %', '100 %'][Math.round((this.fm.flap || 0) * 2)], C.g);
    this._radios(g, r, top); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = C.w; g.font = font(19, 1); g.fillText(`GS ${Math.round(r.gs)} KT    TRK ${d3(r.track ?? r.heading)}°    ETE ${r.gps?.eteText || '--:--'}`, 506, 17); g.fillStyle = C.c; g.fillText(this.page === 'engine' ? 'ENGINE' : 'MAP – NAVIGATION MAP', 506, 47);
    this._softkeys(g, 1);
  }

  _used(r) { const q = r.fuelTotalGal ?? 0; if (this._q0 == null || q > this._q0) this._q0 = q; return this._q0 - q; }

  _engine(g, r, x0, y0, w) {
    g.textBaseline = 'middle'; const T = (t, x, y, px = 20, col = C.w, al = 'left') => { g.font = font(px, 1); g.textAlign = al; g.fillStyle = col; g.fillText(t, x, y); }, run = r.engineRunning;
    [['CHT °F', 100, 500, 420, 460, r.cht || 0, 0], ['EGT °F', 600, 1700, 9999, 9999, r.egt || 0, 1]].forEach(([t, lo, hi, amb, red, val, k]) => {
      const X = x0 + 40 + k * 384, Y = y0 + 52, h = 300; T(t, X, Y - 24, 21, C.d);
      for (let q = 0; q <= 4; q++) { const v = lo + ((hi - lo) * q) / 4, yy = Y + h - (h * q) / 4; g.fillStyle = C.line; g.fillRect(X + 48, yy, 272, 1); T(Math.round(v), X + 42, yy, 16, C.d, 'right'); }
      CYL.forEach((d, i) => { const v = run ? val + d[k] : val, bh = clamp((v - lo) / (hi - lo), 0, 1) * h, x = X + 58 + i * 44; g.fillStyle = v > red ? C.r : v > amb ? C.y : C.g; g.fillRect(x, Y + h - bh, 28, bh); T(i + 1, x + 14, Y + h + 18, 18, C.w, 'center'); T(Math.round(v), x + 14, Y + h + 40, 15, C.d, 'center'); });
    });
    const Y = y0 + 446, L = [['GÜÇ', `${Math.round(r.pctPower || 0)} %   ${Math.round(r.hp || 0)} HP`], ['YAKIT AKIŞI', `${(+r.fuelFlow).toFixed(1)} GPH`], ['MENZİL', r.fuelFlow > 1 ? `${Math.round((r.fuelTotalGal / r.fuelFlow) * r.gs)} NM` : '---'], ['HAVADA KALIŞ', r.fuelFlow > 1 ? `${(r.fuelTotalGal / r.fuelFlow).toFixed(1)} SA` : '---']]; L.forEach(([a, b], i) => { T(a, x0 + 40, Y + i * 34, 20, C.d); T(b, x0 + 340, Y + i * 34, 22, C.w, 'right'); });
    const R = [['YAKIT', `${Math.round(r.fuelTotalGal || 0)} GAL`], ['ALT 1 / ALT 2', `${Math.round(r.genAmps?.[0] || 0)} / ${Math.round(r.genAmps?.[1] || 0)} A`], ['OAT', `${Math.round(r.oat)} °C`]]; if (this.leanMax > 0) R.push(['LEAN', `PEAK ${Math.round(this.leanMax)}   Δ ${Math.round((r.egt || 0) - this.leanMax)} °F`]); R.forEach(([a, b], i) => { T(a, x0 + 424, Y + i * 34, 20, C.d); T(b, x0 + w - 40, Y + i * 34, 22, C.w, 'right'); });
  }

  // vacuum-free electric standby horizon: round face, 256 px
  // standby display (Mid-Continent MD302): attitude on the left screen, airspeed, altitude and baro on the right one
  drawSTBY(r) {
    const { g } = this.stby, h = 194, cy = 97, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, 512, h); if (!r.powered) return;
    const p = clamp(r.pitch || 0, -40, 40), k = 3.3, clip = (x, w) => { g.save(); g.beginPath(); g.rect(x, 0, w, h); g.clip(); };
    clip(0, 256); g.translate(128, cy); g.rotate(-(r.bank || 0) * DEG); g.save(); g.translate(0, p * k);
    g.fillStyle = '#1f6fc0'; g.fillRect(-300, -400, 600, 400); g.fillStyle = '#7a4d20'; g.fillRect(-300, 0, 600, 400); g.fillStyle = g.strokeStyle = '#fff'; g.fillRect(-300, -1.2, 600, 2.4);
    g.font = font(13, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 2; for (let a = -30; a <= 30; a += 5) if (a) { const w = a % 10 ? 11 : 24; g.beginPath(); g.moveTo(-w, -a * k); g.lineTo(w, -a * k); g.stroke(); if (!(a % 10)) { g.fillText(Math.abs(a), -w - 13, -a * k); g.fillText(Math.abs(a), w + 13, -a * k); } } g.restore();
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const q = (a - 90) * DEG, l = a % 30 ? 7 : 12; g.beginPath(); g.moveTo(Math.cos(q) * 84, Math.sin(q) * 84); g.lineTo(Math.cos(q) * (84 + l), Math.sin(q) * (84 + l)); g.stroke(); } g.restore();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(128, 15); g.lineTo(121, 27); g.lineTo(135, 27); g.fill(); g.fillStyle = C.y; g.fillRect(70, cy - 3, 34, 6); g.fillRect(152, cy - 3, 34, 6); g.fillRect(125, cy - 3, 6, 6);
    g.fillStyle = '#fff'; g.fillRect(128 + clamp((r.slip || 0) * 3, -26, 26) - 10, 30, 20, 5);
    const tape = (x, w, v, step, px, dig, right) => { clip(x, w); g.fillStyle = '#1b2126'; g.fillRect(x, 0, w, h); g.fillStyle = g.strokeStyle = '#e8ecef'; g.lineWidth = 2; g.font = font(17, 1); g.textBaseline = 'middle'; g.textAlign = right ? 'left' : 'right';
      for (let a = Math.ceil((v - 110 / px) / step) * step; a < v + 110 / px; a += step) { const y = cy - (a - v) * px; if (a < 0) continue; g.beginPath(); g.moveTo(right ? x : x + w, y); g.lineTo(right ? x + 9 : x + w - 9, y); g.stroke(); g.fillText(a, right ? x + 14 : x + w - 14, y); }
      g.fillStyle = '#000'; g.fillRect(x, cy - 15, w, 30); g.strokeRect(x + 1, cy - 15, w - 2, 30); g.fillStyle = '#fff'; g.font = font(dig, 1); g.textAlign = 'center'; g.fillText(Math.max(0, Math.round(v)), x + w / 2, cy + 1); g.restore(); };
    tape(262, 84, r.ias || 0, 10, 2.1, 25); tape(414, 98, Math.round((r.altitude || 0) / 10) * 10, 100, 0.28, 25, true);
    g.textAlign = 'center'; g.fillStyle = C.d; g.font = font(14, 1); g.fillText('KT', 380, 60); g.fillText('FT', 380, 134); g.fillStyle = '#fff'; g.font = font(19, 1); g.fillText(d3(r.heading || 0) + '°', 380, 97); g.fillStyle = C.c; g.font = font(17, 1); g.fillText(st.altimeter.baro.toFixed(2), 380, 178);
  }

  dispose() { for (const s of [this.pfd, this.mfd, this.stby]) s.tex.dispose(); }
}
