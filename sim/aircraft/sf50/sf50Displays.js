// Cirrus Vision SF50 displays (own drawing, laid out like Garmin's Perspective Touch+): PFD (attitude over terrain and
// runways, tapes, HSI), MFD (moving map + engine / systems strip), standby instrument, three touch controllers.
// Every screen is a canvas texture; at most one is redrawn per frame. Touch buttons: gtc[i].buttons = [{x,y,w,h,act}].
import * as THREE from 'three';

const DEG = Math.PI / 180, FT = 3.28084, NM = 1852;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const w360 = (a) => ((a % 360) + 360) % 360, w180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const d3 = (a) => String(Math.round(w360(a)) || 360).padStart(3, '0');
const C = { w: '#f2f4f5', c: '#35e0f0', g: '#33e060', m: '#ff4df2', y: '#ffd93a', r: '#ff3b30', d: '#8d959b', bg: '#04070a', box: 'rgba(8,11,14,.78)', line: '#3b444b' };
const font = (px, b = 0) => `${b ? '600 ' : ''}${px}px "Roboto Condensed","Arial Narrow",Arial,sans-serif`;
const RANGES = [2.5, 5, 10, 20, 40, 80, 160];

export class SF50Displays {
  constructor({ sys, fm, world, aniso = 8 }) {
    Object.assign(this, { sys, fm, world });
    this.range = 3; this.t = 0; this.next = 0; this.iasT = 0; this.altT = 0;
    this.page = ['home', 'radio', 'ap'];
    this.flash = null;
    const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = aniso; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; return { cv, g: cv.getContext('2d'), tex, W: w, H: h, last: -9, buttons: [] }; };
    this.pfd = mk(1024, 643); this.mfd = mk(1024, 643); this.stby = mk(256, 256);
    this.gtc = [mk(560, 337), mk(560, 337), mk(560, 337)];
    this.map = document.createElement('canvas'); this.map.width = 96; this.map.height = 96; // terrain raster
    this.mapS = { row: 0, img: null, cx: 0, cz: 0, span: 0, ready: false };
  }

  // called once per frame: redraws the screen that is most overdue
  update(dt, r) {
    if (!r) return;
    this.t += dt;
    const k = Math.min(1, dt * 2);
    this.dIas = (this.dIas || 0) + (((r.ias - (this._i ?? r.ias)) / Math.max(dt, 1e-3)) - (this.dIas || 0)) * k; this._i = r.ias;
    const S = [[this.pfd, 0.045, () => this.drawPFD(r)], [this.mfd, 0.2, () => this.drawMFD(r)], [this.stby, 0.12, () => this.drawSTBY(r)], ...this.gtc.map((q, i) => [q, 0.33, () => this.drawGTC(q, i, r)])];
    let best = null, late = 0;
    for (const s of S) { const o = (this.t - s[0].last) / s[1]; if (o > 1 && o > late) { late = o; best = s; } }
    if (best) { best[2](); best[0].last = this.t; best[0].tex.needsUpdate = true; }
    if (r.avionicsPowered) this._terrain();
  }

  touch(i) { this.gtc[i].last = -9; }

  // ---------- attitude over terrain ----------
  _attitude(g, x, y, w, h, r, ppd, cy) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    const cx = x + w / 2, R = w * 1.3;
    g.translate(cx, cy); g.rotate(-r.bank * DEG); g.translate(0, r.pitch * ppd);
    const sky = g.createLinearGradient(0, -34 * ppd, 0, 0); sky.addColorStop(0, '#0b3f8f'); sky.addColorStop(0.75, '#3f86cf'); sky.addColorStop(1, '#9cc3e4');
    g.fillStyle = sky; g.fillRect(-R, -90 * ppd - h, 2 * R, 90 * ppd + h);
    const gr = g.createLinearGradient(0, 0, 0, 26 * ppd); gr.addColorStop(0, '#8c8a62'); gr.addColorStop(0.18, '#6d6a3c'); gr.addColorStop(1, '#4a3a1d');
    g.fillStyle = gr; g.fillRect(-R, 0, 2 * R, 90 * ppd + h);
    // ground grid on the surface below: lines every 500 m / 2 km, moving with the aircraft
    const agl = Math.max(15, (r.agl ?? 300)), P = this.fm.pos, hd = r.trueHeading * DEG, sn = Math.sin(hd), cs = Math.cos(hd);
    const f = ppd / DEG, proj = (X, Y, Z) => { const dx = X - P[0], dz = Z - P[2], fw = dx * sn - dz * cs, rt = dx * cs + dz * sn; return fw > 1 ? [(rt / fw) * f, ((P[1] - Y) / fw) * f] : null; };
    const step = agl > 1200 ? 4000 : agl > 250 ? 1000 : 250, Y0 = P[1] - agl;
    g.strokeStyle = 'rgba(20,18,8,.28)'; g.lineWidth = 1.2; g.beginPath();
    for (let q = 1; q <= 14; q++) { const d = Math.max(0, q * step - ((P[0] * sn - P[2] * cs) % step + step) % step); if (d < agl * 0.4) continue; const v = (agl / d) * f; g.moveTo(-R, v); g.lineTo(R, v); }
    const lat = ((P[0] * cs + P[2] * sn) % step + step) % step;
    for (let q = -14; q <= 14; q++) { const o = q * step - lat, n = agl * 0.6, m = step * 14; g.moveTo((o / n) * f, (agl / n) * f); g.lineTo((o / m) * f, (agl / m) * f); }
    g.stroke();
    // runways of the airports around
    if (this.world?.airports) for (const a of this.world.airports) {
      const d = Math.hypot(a.x - P[0], a.z - P[2]); if (d > 28000) continue;
      for (const q of a.runways || []) {
        const rx = q.x ?? a.x, rz = q.z ?? a.z, h2 = q.heading * DEG, L = q.length / 2, W = (q.width || 30) / 2, e = a.elev ?? Y0, ux = Math.sin(h2), uz = -Math.cos(h2);
        // clip to the part ahead of the aircraft
        const fc = (rx - P[0]) * sn - (rz - P[2]) * cs, fu = ux * sn - uz * cs; let t0 = -L, t1 = L; const nr = 12;
        if (Math.abs(fu) > 1e-3) { const tn = (nr + W - fc) / fu; if (fu > 0) t0 = Math.max(t0, tn); else t1 = Math.min(t1, tn); } else if (fc < nr) continue;
        if (t0 >= t1) continue;
        const pt = (t, s) => proj(rx + ux * t - uz * s * W, e, rz + uz * t + ux * s * W), c = [pt(t0, -1), pt(t0, 1), pt(t1, 1), pt(t1, -1)]; if (c.some((p) => !p)) continue;
        g.beginPath(); c.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = '#5c6064'; g.fill(); g.strokeStyle = '#e8e8e8'; g.lineWidth = 1; g.stroke();
      }
    }
    g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-R, 0); g.lineTo(R, 0); g.stroke();
    // pitch ladder
    g.fillStyle = '#fff'; g.font = font(17); g.textBaseline = 'middle';
    for (let p = -30; p <= 40; p += 2.5) { if (!p) continue; const yy = -p * ppd; if (Math.abs(yy + r.pitch * ppd) > 7.5 * ppd * 1.9) continue; const L = p % 10 === 0 ? 58 : p % 5 === 0 ? 32 : 14; g.beginPath(); g.moveTo(-L, yy); g.lineTo(L, yy); g.stroke(); if (p % 10 === 0) { g.textAlign = 'right'; g.fillText(Math.abs(p), -L - 7, yy); g.textAlign = 'left'; g.fillText(Math.abs(p), L + 7, yy); } }
    g.restore();
  }

  _roll(g, cx, cy, R, r) {
    g.save(); g.translate(cx, cy); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2;
    g.save(); g.rotate(-r.bank * DEG);
    g.beginPath(); g.arc(0, 0, R, -150 * DEG, -30 * DEG); g.stroke();
    for (const a of [10, 20, 30, 45, 60]) for (const s of [-1, 1]) { const q = (-90 + s * a) * DEG, l = a === 30 || a === 60 ? 18 : 10; g.beginPath(); g.moveTo(Math.cos(q) * R, Math.sin(q) * R); g.lineTo(Math.cos(q) * (R + l), Math.sin(q) * (R + l)); g.stroke(); }
    g.beginPath(); g.moveTo(0, -R); g.lineTo(-9, -R - 15); g.lineTo(9, -R - 15); g.fill(); g.restore();
    g.beginPath(); g.moveTo(0, -R + 2); g.lineTo(-9, -R + 17); g.lineTo(9, -R + 17); g.fill();
    g.fillRect(-9 + clamp(r.slip || 0, -1.4, 1.4) * 14, -R + 20, 18, 5); g.restore();
  }

  _tape(g, x, y, w, h, v, per, major, minor, right, fmt) { // scrolling scale
    g.fillStyle = 'rgba(10,14,18,.5)'; g.fillRect(x, y, w, h);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2; g.font = font(24); g.textBaseline = 'middle'; g.textAlign = right ? 'left' : 'right';
    const c = y + h / 2, n = h / 2 / per;
    for (let q = Math.ceil((v - n) / minor) * minor; q <= v + n; q += minor) { if (q < 0 && !right) continue; const yy = c - (q - v) * per, M = Math.abs(q / major - Math.round(q / major)) < 1e-6, l = M ? 16 : 9; g.beginPath(); if (right) { g.moveTo(x, yy); g.lineTo(x + l, yy); } else { g.moveTo(x + w, yy); g.lineTo(x + w - l, yy); } g.stroke(); if (M) g.fillText(fmt ? fmt(q) : q, right ? x + 21 : x + w - 21, yy); }
    g.restore();
  }

  drawPFD(r) {
    const { g, W, H } = this.pfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    if (!r.powered) return;
    const top = 42, cx = 470, cy = 250, v = r.vSpeeds || {};
    this._attitude(g, 0, top, W, H - top, r, 11.2, cy);
    this._roll(g, cx + 42, cy, 168, r);
    // aircraft symbol + flight director
    const X = cx + 42;
    if (r.ap?.on) { g.fillStyle = 'rgba(255,77,242,.85)'; const b = clamp(this._fd(r)[0] - r.bank, -25, 25), p = clamp(this._fd(r)[1] - r.pitch, -8, 8); g.save(); g.translate(X, cy - p * 11.2); g.rotate(b * DEG); g.beginPath(); for (const s of [-1, 1]) { g.moveTo(0, -4); g.lineTo(s * 88, 26); g.lineTo(s * 88, 34); g.lineTo(0, 6); } g.fill(); g.restore(); }
    g.fillStyle = '#ffe100'; g.strokeStyle = '#000'; g.lineWidth = 1; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X, cy); g.lineTo(X + s * 78, cy + 32); g.lineTo(X + s * 46, cy + 32); g.closePath(); g.fill(); g.stroke(); g.fillRect(X + s * 150 - 22, cy - 4, 44, 8); g.strokeRect(X + s * 150 - 22, cy - 4, 44, 8); }
    // flight-path marker
    if (r.gs > 30) { const gam = Math.atan2(this.fm.vel[1], Math.hypot(this.fm.vel[0], this.fm.vel[2])) / DEG, dr = clamp(w180(r.track - r.trueHeading), -12, 12), a = -r.bank * DEG, px = dr * 11.2, py = (r.pitch - gam) * 11.2; const u = X + px * Math.cos(a) - py * Math.sin(a), q = cy + px * Math.sin(a) + py * Math.cos(a); g.strokeStyle = C.g; g.lineWidth = 2.5; g.beginPath(); g.arc(u, q, 8, 0, 7); g.moveTo(u - 8, q); g.lineTo(u - 20, q); g.moveTo(u + 8, q); g.lineTo(u + 20, q); g.moveTo(u, q - 8); g.lineTo(u, q - 16); g.stroke(); }
    // ---- airspeed
    const ax = 92, aw = 92, ay = 78, ah = 344, per = 3.5, ac = ay + ah / 2, ias = Math.max(0, r.ias);
    this._tape(g, ax, ay, aw, ah, ias, per, 20, 10, false);
    const band = (a, b, col, wd = 7) => { const y1 = clamp(ac - (b - ias) * per, ay, ay + ah), y2 = clamp(ac - (a - ias) * per, ay, ay + ah); if (y2 > y1) { g.fillStyle = col; g.fillRect(ax + aw - wd, y1, wd, y2 - y1); } };
    band(0, v.vs0 ?? 67, C.r); band(v.vs0 ?? 67, v.vfe?.[2] ?? 150, '#fff', 4); band(v.vs ?? 82, v.vmo ?? 250, C.g, 4); band(v.vmo ?? 250, 600, C.r);
    g.font = font(17, 1); g.textAlign = 'left'; for (const [n, q] of [['R', v.vr], ['RF', v.vref], ['Y', v.vy]]) { const yy = ac - (q - ias) * per; if (q && yy > ay + 8 && yy < ay + ah - 8) { g.fillStyle = C.box; g.fillRect(ax + aw + 2, yy - 10, n.length * 10 + 8, 20); g.fillStyle = C.c; g.textBaseline = 'middle'; g.fillText(n, ax + aw + 6, yy + 1); } }
    const tr = clamp((this.dIas || 0) * 6, -40, 40); g.fillStyle = C.m; g.fillRect(ax + aw + 1, tr > 0 ? ac - tr * per : ac, 4, Math.abs(tr * per));
    const box = (x, y, w, h, t, col, px = 24, al = 'center') => { g.fillStyle = '#05080a'; g.strokeStyle = '#cfd4d7'; g.lineWidth = 1.5; g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); g.fillStyle = col; g.font = font(px, 1); g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, al === 'center' ? x + w / 2 : al === 'right' ? x + w - 6 : x + 6, y + h / 2 + 1); };
    const oS = ias > (v.vmo ?? 250) || r.overspeed; box(ax + 4, ac - 23, 70, 46, r.ias < 20 ? '---' : Math.round(ias), oS ? C.r : r.stallWarning ? C.r : C.w, 34);
    box(ax, ay + ah, aw, 28, `M ${r.mach > 0.2 ? r.mach.toFixed(2).slice(1) : '--'}`, C.w, 20); box(ax, ay + ah + 30, aw, 26, `TAS ${Math.round(r.tas)}`, C.w, 18); box(ax, ay + ah + 58, aw, 26, `GS ${Math.round(r.gs)}`, C.m, 18);
    // ---- altitude + VSI
    const lx = 742, lw = 116, lc = ac, alt = r.altitude, pa = 0.36;
    this._tape(g, lx, ay, lw, ah, alt, pa, 100, 20, true, (q) => q);
    const by = clamp(lc - (st.ap.altTarget - alt) * pa, ay, ay + ah); g.fillStyle = C.c; g.beginPath(); g.moveTo(lx, by); g.lineTo(lx + 9, by - 9); g.lineTo(lx + 9, by - 17); g.lineTo(lx - 3, by - 17); g.lineTo(lx - 3, by + 17); g.lineTo(lx + 9, by + 17); g.lineTo(lx + 9, by + 9); g.fill();
    const rad = r.agl * FT; if (rad < 2500) { const gy = clamp(lc + rad * pa, ay, ay + ah); g.fillStyle = 'rgba(150,100,40,.75)'; g.fillRect(lx, gy, lw, ay + ah - gy); box(lx - 86, ay + ah - 30, 80, 28, `RA ${Math.round(rad < 100 ? rad / 2 : rad / 10) * (rad < 100 ? 2 : 10)}`, C.g, 20); }
    box(lx + 10, lc - 23, lw - 8, 46, String(Math.round(alt / 10) * 10), C.w, 32, 'right');
    box(lx, ay - 32, lw, 30, st.ap.altTarget + ' FT', C.c, 22); box(lx, ay + ah, lw, 28, `${st.altimeter.baro.toFixed(2)} IN`, C.c, 21);
    const vx = lx + lw + 2, vv = clamp(r.vsi, -4000, 4000), vy = lc - Math.sign(vv) * Math.pow(Math.abs(vv) / 4000, 0.65) * (ah / 2 - 20);
    g.fillStyle = 'rgba(10,14,18,.5)'; g.fillRect(vx, ay + 16, 46, ah - 32); g.strokeStyle = g.fillStyle = '#fff'; g.font = font(15); g.textAlign = 'left'; for (const q of [500, 1000, 2000, 4000]) for (const s of [-1, 1]) { const yy = lc - s * Math.pow(q / 4000, 0.65) * (ah / 2 - 20); g.beginPath(); g.moveTo(vx, yy); g.lineTo(vx + 8, yy); g.stroke(); if (q > 500) g.fillText(q / 1000, vx + 12, yy + 1); }
    g.fillStyle = '#05080a'; g.beginPath(); g.moveTo(vx, vy); g.lineTo(vx + 12, vy - 13); g.lineTo(vx + 64, vy - 13); g.lineTo(vx + 64, vy + 13); g.lineTo(vx + 12, vy + 13); g.closePath(); g.fill(); g.stroke(); g.fillStyle = C.w; g.font = font(19, 1); g.textAlign = 'right'; g.fillText(Math.abs(vv) < 50 ? '0' : Math.round(vv / 50) * 50, vx + 61, vy + 1);
    // ---- HSI
    const hx = X, hy = 527, hr = 104, hdg = r.heading, n1 = r.nav1 || {}; g.save(); g.fillStyle = 'rgba(8,11,14,.62)'; g.beginPath(); g.arc(hx, hy, hr + 6, 0, 7); g.fill(); g.translate(hx, hy); g.strokeStyle = g.fillStyle = '#fff';
    g.lineWidth = 2; for (let a = 0; a < 360; a += 10) { const q = (a - hdg - 90) * DEG, l = a % 30 ? 8 : 13; g.beginPath(); g.moveTo(Math.cos(q) * hr, Math.sin(q) * hr); g.lineTo(Math.cos(q) * (hr - l), Math.sin(q) * (hr - l)); g.stroke(); if (a % 30 === 0) { g.save(); g.rotate((a - hdg) * DEG); g.font = font(20, 1); g.textAlign = 'center'; g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] || a / 10, 0, -hr + 25); g.restore(); } }
    g.save(); g.rotate((st.ap.hdgBug - hdg) * DEG); g.fillStyle = C.c; g.beginPath(); g.moveTo(-13, -hr - 2); g.lineTo(-13, -hr + 9); g.lineTo(-5, -hr + 9); g.lineTo(0, -hr + 1); g.lineTo(5, -hr + 9); g.lineTo(13, -hr + 9); g.lineTo(13, -hr - 2); g.fill(); g.restore();
    const crs = n1.isLoc ? n1.course : st.nav1.obs, col = C.g; g.save(); g.rotate((crs - hdg) * DEG); g.strokeStyle = g.fillStyle = col; g.lineWidth = 4; g.beginPath(); g.moveTo(0, 74); g.lineTo(0, 42); g.moveTo(0, -42); g.lineTo(0, -66); g.stroke(); g.beginPath(); g.moveTo(0, -80); g.lineTo(-9, -62); g.lineTo(9, -62); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; for (const s of [-2, -1, 1, 2]) { g.beginPath(); g.arc(s * 24, 0, 3.5, 0, 7); g.stroke(); } if (n1.valid) { const o = (n1.cdi || 0) * 48; g.strokeStyle = col; g.lineWidth = 4; g.beginPath(); g.moveTo(o, -38); g.lineTo(o, 38); g.stroke(); if (!n1.isLoc && n1.toFrom !== 'OFF') { const s = n1.toFrom === 'TO' ? -1 : 1; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, s * 32); g.lineTo(-9, s * 18); g.lineTo(9, s * 18); g.fill(); } } g.restore();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -13); g.lineTo(3, -3); g.lineTo(15, 4); g.lineTo(3, 3); g.lineTo(6, 12); g.lineTo(-6, 12); g.lineTo(-3, 3); g.lineTo(-15, 4); g.lineTo(-3, -3); g.fill(); g.restore();
    box(hx - 34, hy - hr - 36, 68, 28, d3(hdg) + '°', C.w, 23); box(hx - 206, hy - hr - 8, 86, 26, 'HDG ' + d3(st.ap.hdgBug), C.c, 19); box(hx + 122, hy - hr - 8, 86, 26, 'CRS ' + d3(crs), col, 19);
    if (n1.gsValid) { const gx = lx - 24, gy = lc; g.fillStyle = 'rgba(10,14,18,.6)'; g.fillRect(gx, gy - 90, 20, 180); g.strokeStyle = '#fff'; for (const s of [-2, -1, 1, 2]) { g.beginPath(); g.arc(gx + 10, gy + s * 38, 4, 0, 7); g.stroke(); } g.fillStyle = C.g; g.beginPath(); const q = gy - n1.gs * 76; g.moveTo(gx + 10, q - 10); g.lineTo(gx + 18, q); g.lineTo(gx + 10, q + 10); g.lineTo(gx + 2, q); g.fill(); }
    // bottom-left / right data blocks
    g.fillStyle = C.box; g.fillRect(0, 548, 262, 95); g.fillRect(752, 548, 272, 95); g.textAlign = 'left'; g.font = font(19, 1); g.fillStyle = C.g; g.fillText(`NAV1 ${st.nav1.active.toFixed(2)}  ${n1.ident || ''}`, 10, 565); g.fillText(n1.dme != null ? `DME ${n1.dme.toFixed(1)} NM` : n1.valid ? `${(n1.distance / NM).toFixed(1)} NM` : '', 10, 590); g.fillStyle = C.w; g.fillText(`OAT ${Math.round(r.oat)}°C`, 10, 615);
    const wn = this._wind(r); g.fillText(wn ? `${d3(wn[0])}° / ${Math.round(wn[1])} kt` : '', 120, 615); if (r.gps?.valid) { g.fillStyle = C.m; g.fillText(`${r.gps.id}  ${r.gps.dist.toFixed(1)} NM  ${d3(r.gps.brg)}°`, 762, 565); }
    g.fillStyle = C.w; g.fillText(`XPDR ${st.xpdr.code} ${r.xpdr.mode}`, 762, 590); const tm = Math.floor(this.t); g.fillText(`FLT ${String(Math.floor(tm / 3600)).padStart(2, '0')}:${String(Math.floor(tm / 60) % 60).padStart(2, '0')}:${String(tm % 60).padStart(2, '0')}`, 762, 615);
    // top bar: AFCS modes + radios; alerts
    g.fillStyle = '#0a0e11'; g.fillRect(0, 0, W, top); g.fillStyle = C.line; g.fillRect(0, top - 1, W, 1); g.font = font(22, 1); g.fillStyle = C.w; g.textAlign = 'left'; g.fillText(`COM1 ${st.com1.active.toFixed(3)}`, 10, 21); g.textAlign = 'right'; g.fillText(`COM2 ${st.com2.active.toFixed(3)}`, W - 10, 21); g.textAlign = 'center';
    if (r.ap?.on) { g.fillStyle = C.g; g.fillText(r.ap.lateral, X - 150, 21); g.fillText('AP', X - 40, 21); g.fillText('YD', X + 10, 21); g.fillText(r.ap.vertical + (r.ap.vertical === 'VS' ? ` ${r.ap.vsTarget}` : ''), X + 120, 21); g.fillStyle = '#fff'; g.font = font(16); g.fillText((r.ap.armed || []).join(' '), X + 210, 21); } else { g.fillStyle = r.ap?.disconnectAlert ? C.y : C.d; g.fillText(r.ap?.disconnectAlert ? 'AP OFF' : 'FD  ·  AP OFF', X, 21); }
    const al = this.alerts(r); al.slice(0, 5).forEach(([t, k], i) => { g.fillStyle = k > 1 ? C.r : k ? C.y : C.w; if (k > 1) { g.fillRect(884, 446 + i * 24 - 11, 136, 22); g.fillStyle = '#fff'; } g.font = font(18, 1); g.textAlign = 'right'; g.fillText(t, 1014, 446 + i * 24 + 1); });
    if (r.stickShaker || r.stallWarning) { g.fillStyle = C.r; g.fillRect(X - 62, cy - 118, 124, 32); g.fillStyle = '#fff'; g.font = font(25, 1); g.textAlign = 'center'; g.fillText('STALL', X, cy - 101); }
    if (!r.avionicsPowered) { g.fillStyle = 'rgba(4,7,10,.9)'; g.fillRect(X - 170, cy + 60, 340, 34); g.fillStyle = C.y; g.font = font(21, 1); g.textAlign = 'center'; g.fillText('AVIONICS OFF', X, cy + 78); }
  }

  _fd(r) { // command bars: bank from the lateral mode error, pitch from the vertical one
    const s = this.sys.state, e = r.ap.lateral === 'HDG' ? w180(s.ap.hdgBug - r.heading) : (r.nav1?.cdi || 0) * 20 * (r.ap.lateral === 'ROL' ? 0 : 1);
    const vs = r.ap.vertical === 'VS' ? s.ap.vsTarget : r.ap.vertical === 'ALT' ? ((r.ap.altHold ?? r.altitude) - r.altitude) * 4 : r.vsi;
    return [clamp(e * 1.2, -25, 25), r.pitch + clamp((vs - r.vsi) / 200, -5, 5)];
  }

  _wind(r) { const w = this.sys.wind; if (!Array.isArray(w)) return null; const s = Math.hypot(w[0], w[2]) * 1.94384; return s < 1 ? null : [w360(Math.atan2(-w[0], w[2]) / DEG), s]; }

  alerts(r) {
    const a = r.annunciators || {}, out = [], q = (c, t, k) => c && out.push([t, k]), run = r.engineRunning;
    q(r.caps, 'CAPS ACTIVE', 2); q(a.overspeed, 'OVERSPEED', 2); q(a.gearHorn || (a.gearUnsafe && a.gearHorn), 'GEAR', 2); q(run && a.oilPress, 'OIL PRESS', 2); q(a.lowVolts, 'LOW VOLTS', 1);
    q(!run, 'ENGINE OFF', 1); q(a.gen1, 'GEN 1', 1); q(a.gen2, 'GEN 2', 1); q(a.lowFuelL || a.lowFuelR, 'FUEL LOW', 1); q(run && a.hydPress && a.gearUnsafe, 'HYD PRESS', 1); q(this.fm.controls.parkingBrake, 'PARK BRAKE', 0); q(!this.sys.state.pitotHeat && r.oat < 5, 'PITOT HEAT', 1); q(a.start1, 'STARTER', 0);
    return out;
  }

  // ---------- moving map ----------
  _terrain() { // a few raster rows per frame
    const S = this.mapS, n = 96, span = RANGES[this.range] * NM * 3.0, P = this.fm.pos, wd = this.world; if (!wd?.groundAt) return;
    if (!S.img) { S.img = new ImageData(n, n); S.span = 0; }
    if (S.row === 0) { if (S.ready && S.span === span && Math.hypot(P[0] - S.cx, P[2] - S.cz) < span * 0.08) return; S.ncx = P[0]; S.ncz = P[2]; S.nspan = span; }
    for (let k = 0; k < 3 && S.row < n; k++, S.row++) for (let i = 0; i < n; i++) {
      const x = S.ncx + ((i + 0.5) / n - 0.5) * S.nspan, z = S.ncz + ((S.row + 0.5) / n - 0.5) * S.nspan; let q = null; try { q = wd.groundAt(x, z); } catch { /* tile not loaded */ }
      const h = q?.height ?? 0, wet = !q || q.water || h < 0.2, t = clamp(h / 900, 0, 1), o = (S.row * n + i) * 4;
      const c = wet ? [18, 50, 88] : [44 + 96 * t, 74 + 26 * t, 38 + 14 * t]; S.img.data.set([...c, 255], o);
    }
    if (S.row >= n) { this.map.getContext('2d').putImageData(S.img, 0, 0); S.row = 0; S.cx = S.ncx; S.cz = S.ncz; S.span = S.nspan; S.ready = true; }
  }

  drawMFD(r) {
    const { g, W, H } = this.mfd, st = this.sys.state; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H); if (!r.powered) return;
    const E = 268; // engine strip width
    // ---- map (heading up)
    if (r.avionicsPowered) {
      const mw = W - E, cx = E + mw / 2, cy = 380, R = 236, rng = RANGES[this.range], ppm = R / (rng * NM), P = this.fm.pos, hd = r.trueHeading * DEG;
      g.save(); g.beginPath(); g.rect(E, 34, mw, H - 34); g.clip(); g.fillStyle = '#123258'; g.fillRect(E, 34, mw, H); g.translate(cx, cy); g.rotate(-hd);
      const S = this.mapS; if (S.ready) { g.imageSmoothingEnabled = true; const s = S.span * ppm; g.drawImage(this.map, (S.cx - P[0]) * ppm - s / 2, (S.cz - P[2]) * ppm - s / 2, s, s); }
      const at = (x, z) => [(x - P[0]) * ppm, (z - P[2]) * ppm], label = (x, y, t, col, px = 17) => { g.save(); g.translate(x, y); g.rotate(hd); g.font = font(px, 1); g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(t, 11, 0); g.fillStyle = col; g.fillText(t, 11, 0); g.restore(); };
      for (const a of this.world?.airports || []) { const [x, y] = at(a.x, a.z); if (Math.hypot(x, y) > 640) continue; g.strokeStyle = '#e9edf0'; for (const q of a.runways || []) { const [u, v] = at(q.x ?? a.x, q.z ?? a.z), h = q.heading * DEG, L = (q.length / 2) * ppm; if (L < 4) continue; g.lineWidth = Math.max(2.5, (q.width || 30) * ppm); g.beginPath(); g.moveTo(u - Math.sin(h) * L, v + Math.cos(h) * L); g.lineTo(u + Math.sin(h) * L, v - Math.cos(h) * L); g.stroke(); } g.strokeStyle = C.c; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); label(x, y, a.id, C.c); }
      for (const q of this.world?.navaids || []) { if (!/VOR|NDB/.test(q.type || '')) continue; const [x, y] = at(q.x, q.z); if (Math.hypot(x, y) > 560) continue; g.strokeStyle = /VOR/.test(q.type) ? '#7fe08d' : '#d78be0'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; g[i ? 'lineTo' : 'moveTo'](x + 7 * Math.cos(a), y + 7 * Math.sin(a)); } g.closePath(); g.stroke(); if (rng <= 40) label(x, y, q.id || '', '#9fe8aa', 15); }
      if (r.gps?.valid) { const b = r.gps.brg * DEG, d = r.gps.dist * NM * ppm; g.strokeStyle = C.m; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(b) * d, -Math.cos(b) * d); g.stroke(); }
      g.restore();
      g.save(); g.translate(cx, cy); g.strokeStyle = '#e4e8ea'; g.fillStyle = '#e4e8ea'; g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, R, 0, 7); g.stroke(); g.setLineDash([5, 7]); g.beginPath(); g.arc(0, 0, R / 2, 0, 7); g.stroke(); g.setLineDash([]);
      for (let a = 0; a < 360; a += 10) { g.save(); g.rotate(a * DEG - (r.heading * DEG)); g.beginPath(); g.moveTo(0, -R); g.lineTo(0, -R + (a % 30 ? 7 : 13)); g.stroke(); if (a % 30 === 0) { g.font = font(18, 1); g.textAlign = 'center'; g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] || a / 10, 0, -R + 26); } g.restore(); }
      g.save(); g.rotate((st.ap.hdgBug - r.heading) * DEG); g.fillStyle = C.c; g.fillRect(-10, -R - 6, 20, 6); g.restore(); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.beginPath(); g.moveTo(0, -20); g.lineTo(4, -5); g.lineTo(21, 6); g.lineTo(4, 5); g.lineTo(9, 18); g.lineTo(-9, 18); g.lineTo(-4, 5); g.lineTo(-21, 6); g.lineTo(-4, -5); g.closePath(); g.fill(); g.stroke(); g.restore();
      const tag = (x, y, w, t, col) => { g.fillStyle = C.box; g.fillRect(x, y, w, 26); g.fillStyle = col; g.font = font(18, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x + w / 2, y + 14); };
      tag(cx - 30, cy - R - 32, 60, d3(r.heading) + '°', C.w); tag(W - 92, H - 36, 84, `${rng} NM`, C.w); tag(E + 8, H - 36, 120, 'HEADING UP', C.w); if (r.gps?.valid) tag(E + 8, 42, 210, `${r.gps.id}  ${r.gps.dist.toFixed(1)} NM  ${r.gps.eteText}`, C.m); tag(W - 122, 42, 114, `GS ${Math.round(r.gs)} KT`, C.m);
    } else { g.fillStyle = C.d; g.font = font(24, 1); g.textAlign = 'center'; g.fillText('AVIONICS OFF', E + (W - E) / 2, H / 2); }
    // ---- engine / systems strip
    g.fillStyle = '#0a0e11'; g.fillRect(0, 0, W, 34); g.fillStyle = C.w; g.font = font(20, 1); g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(`NAV1 ${st.nav1.active.toFixed(2)}   NAV2 ${st.nav2.active.toFixed(2)}`, E + 14, 18); g.textAlign = 'right'; g.fillText('MAP · ENGINE', W - 12, 18); g.fillStyle = '#070b0e'; g.fillRect(0, 0, E, H); g.fillStyle = C.line; g.fillRect(E - 2, 0, 2, H);
    const arc = (x, y, R, t, v, max, red, dg, unit) => { const a0 = 150 * DEG, a1 = 390 * DEG, f = (q) => a0 + clamp(q / max, 0, 1) * (a1 - a0); g.lineWidth = 9; g.strokeStyle = '#2a3238'; g.beginPath(); g.arc(x, y, R, a0, a1); g.stroke(); g.strokeStyle = C.r; g.beginPath(); g.arc(x, y, R, f(red), a1); g.stroke(); const bad = v > red; g.strokeStyle = bad ? C.r : '#e9edef'; g.lineWidth = 5; g.beginPath(); g.arc(x, y, R - 10, a0, f(v)); g.stroke(); const q = f(v); g.lineWidth = 4; g.beginPath(); g.moveTo(x + Math.cos(q) * (R - 26), y + Math.sin(q) * (R - 26)); g.lineTo(x + Math.cos(q) * (R + 3), y + Math.sin(q) * (R + 3)); g.stroke(); g.fillStyle = bad ? C.r : C.w; g.font = font(30, 1); g.textAlign = 'center'; g.fillText(v.toFixed(dg), x, y + 6); g.fillStyle = C.d; g.font = font(17, 1); g.fillText(t, x, y + 32); if (unit) g.fillText(unit, x, y - 20); };
    arc(76, 82, 58, 'N1 %', r.n1[0], 110, 104, 1); arc(198, 82, 58, 'ITT °C', r.itt[0], 1000, 877, 0);
    g.fillStyle = C.w; const row = (y, a, b, col = C.w) => { g.font = font(18, 1); g.textAlign = 'left'; g.fillStyle = C.d; g.fillText(a, 14, y); g.textAlign = 'right'; g.fillStyle = col; g.fillText(b, E - 16, y); };
    row(152, 'THRUST', `${Math.round(r.thrustPct || 0)} %`, C.c); row(176, 'N2', `${r.n2[0].toFixed(1)} %`, r.n2[0] > 102 ? C.r : C.w); row(200, 'FUEL FLOW', `${Math.round(r.fuelFlowPph[0])} pph`); const op = +r.oilPress[0], ot = r.oilTempC[0]; row(224, 'OIL', `${Math.round(op)} psi  ${Math.round(ot)}°C`, r.engineRunning && op < 25 ? C.r : C.g);
    const hr = (y, t) => { g.fillStyle = C.line; g.fillRect(12, y, E - 26, 1); g.font = font(15, 1); g.textAlign = 'left'; g.fillStyle = '#b9c0c4'; g.fillText(t, 14, y + 14); };
    hr(240, 'FUEL (LB)'); const cap = r.fuelTanks.sideCapacity || 1000; for (const [x, q, n] of [[62, r.fuelLeftLbs, 'L'], [190, r.fuelRightLbs, 'R']]) { g.fillStyle = '#20272c'; g.fillRect(x - 9, 264, 18, 74); const h = 74 * clamp(q / cap, 0, 1); g.fillStyle = q < 150 ? C.y : C.g; g.fillRect(x - 9, 338 - h, 18, h); g.textAlign = 'left'; g.fillStyle = C.w; g.font = font(20, 1); g.fillText(Math.round(q / 5) * 5, x + 16, 304); g.fillStyle = C.d; g.font = font(16, 1); g.fillText(n, x + 16, 326); } row(354, 'TOTAL', `${Math.round(r.fuelTotalLbs / 5) * 5}`);
    hr(370, 'ELECTRICAL'); row(400, 'BUS', `${r.volts.toFixed(1)} V`, r.volts < 24.5 ? C.y : C.g); row(424, 'GEN 1 / 2', `${Math.round(r.genAmps[0])} / ${Math.round(r.genAmps[1])} A`, r.genOnline[0] ? C.g : C.y); row(448, 'BATT', `${Math.round(r.amps)} A`);
    hr(464, 'CABIN'); const ca = clamp(r.pressureAltitude * 0.258, Math.min(r.pressureAltitude, 0), 8000); const dp = Math.max(0, (Math.pow(1 - 6.8756e-6 * ca, 5.2559) - Math.pow(1 - 6.8756e-6 * Math.min(r.pressureAltitude, 36000), 5.2559)) * 14.696); row(494, 'CAB ALT', `${Math.round(ca / 50) * 50} ft`); row(518, 'DIFF', `${dp.toFixed(1)} psi`);
    hr(534, 'FLAPS / GEAR'); const fl = Math.round((this.fm.flap || 0) * 100); row(564, 'FLAPS', `${fl} %`, C.g); row(588, 'TRIM', `${Math.round((this.fm.controls.trim || 0) * 100)}`); g.textAlign = 'center'; for (let i = 0; i < 3; i++) { const x = [134, 60, 208][i], y = 620, d = r.gear.green[i], t = !d && r.gear.posEach[i] > 0.02; g.beginPath(); g.arc(x, y, 14, 0, 7); g.lineWidth = 2.5; g.strokeStyle = d ? C.g : t ? C.y : C.d; g.stroke(); if (d) { g.fillStyle = C.g; g.fill(); } g.fillStyle = d ? '#04250c' : t ? C.y : C.d; g.font = font(14, 1); g.fillText(d ? 'DN' : t ? '//' : 'UP', x, y + 1); }
  }

  drawSTBY(r) {
    const { g, W, H } = this.stby; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H); if (!r.powered) return;
    g.save(); this._attitudeSmall(g, r); g.restore(); this._tape(g, 0, 26, 54, 204, Math.max(0, r.ias), 2.1, 20, 10, false); this._tape(g, 192, 26, 64, 204, r.altitude, 0.2, 200, 100, true, (q) => q / 100);
    const b = (x, w, t) => { g.fillStyle = '#000'; g.fillRect(x, 112, w, 32); g.strokeStyle = '#ccc'; g.strokeRect(x, 112, w, 32); g.fillStyle = C.w; g.font = font(24, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x + w / 2, 129); }; b(0, 52, Math.round(r.ias)); b(186, 70, Math.round(r.altitude / 10) * 10);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, 25); g.fillRect(0, 231, W, 25); g.fillStyle = C.c; g.font = font(19, 1); g.fillText(`${this.sys.state.altimeter.baro.toFixed(2)} IN`, 206, 13); g.fillStyle = C.w; g.fillText(d3(r.heading) + '°', 128, 244);
  }

  _attitudeSmall(g, r) {
    g.beginPath(); g.rect(0, 25, 256, 206); g.clip(); g.translate(122, 128); g.rotate(-r.bank * DEG); g.translate(0, r.pitch * 4); g.fillStyle = '#1f6fc4'; g.fillRect(-300, -500, 600, 500); g.fillStyle = '#6b4a22'; g.fillRect(-300, 0, 600, 500); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-300, 0); g.lineTo(300, 0); for (const p of [-20, -10, 10, 20]) { g.moveTo(-22, -p * 4); g.lineTo(22, -p * 4); } g.stroke(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#ffe100'; g.fillRect(72, 126, 32, 5); g.fillRect(140, 126, 32, 5); g.fillRect(119, 126, 6, 6);
  }

  // ---------- touch controllers ----------
  drawGTC(q, i, r) {
    const { g, W, H } = q, st = this.sys.state, sys = this.sys; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H); q.buttons = []; if (!r.avionicsPowered) return;
    const pg = this.page[i]; g.textBaseline = 'middle';
    const B = (x, y, w, h, t, sub, act, on = false, col = C.w) => { const press = this.flash && this.flash.i === i && this.flash.k === t && this.t - this.flash.t < 0.25; const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, press ? '#5f8fb0' : on ? '#235c3a' : '#2b3338'); gr.addColorStop(1, press ? '#3c6d8d' : on ? '#17432a' : '#1a2024'); g.fillStyle = gr; g.strokeStyle = on ? '#46c878' : '#505a60'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(x, y, w, h, 7); g.fill(); g.stroke(); g.textAlign = 'center'; g.fillStyle = col; g.font = font(sub ? 23 : 22, 1); g.fillText(t, x + w / 2, y + h / 2 + (sub ? -11 : 1)); if (sub) { g.fillStyle = C.c; g.font = font(20, 1); g.fillText(sub, x + w / 2, y + h / 2 + 15); } q.buttons.push({ x: x / W, y: y / H, w: w / W, h: h / H, name: sub ? `${t} ${sub}` : t, act: () => { this.flash = { i, k: t, t: this.t }; act(); this.gtc.forEach((z) => (z.last = -9)); } }); };
    g.fillStyle = '#10161a'; g.fillRect(0, 0, W, 38); g.fillStyle = C.w; g.font = font(20, 1); g.textAlign = 'left'; g.fillText(['PFD', 'RADYO', 'OTOPİLOT'][i], 12, 20); g.textAlign = 'center'; g.fillText(`COM1 ${st.com1.active.toFixed(3)}`, W / 2, 20);
    if (pg !== 'home') B(W - 96, 4, 90, 31, 'Home', '', () => { this.page[i] = 'home'; });
    const go = (p) => () => { this.page[i] = p; };
    if (pg === 'home') {
      const L = [['Radyolar', st.com1.active.toFixed(3), go('radio')], ['Transponder', `${st.xpdr.code} ${st.xpdr.mode}`, go('xpdr')], ['Otopilot', r.ap?.on ? r.ap.lateral + '/' + r.ap.vertical : 'KAPALI', go('ap')], ['Harita −', `${RANGES[this.range]} NM`, () => { this.range = Math.max(0, this.range - 1); }], ['Harita +', `${RANGES[this.range]} NM`, () => { this.range = Math.min(RANGES.length - 1, this.range + 1); }], ['Baro', `${st.altimeter.baro.toFixed(2)} IN`, go('baro')], ['Işıklar', '', go('lights')], ['Gear', st.gear.handle, () => sys.toggle('gear.handle')], ['Panel ışığı', `${Math.round((st.lights.panel || 0) * 100)} %`, () => sys.set('lights.panel', (st.lights.panel || 0) >= 0.99 ? 0 : (st.lights.panel || 0) + 0.25)]];
      L.forEach(([t, s, a], k) => B(10 + (k % 3) * 182, 48 + Math.floor(k / 3) * 96, 174, 88, t, s, a));
    } else if (pg === 'radio') {
      [['com1', 3, 0.025], ['com2', 3, 0.025], ['nav1', 2, 0.05]].forEach(([k, d, s], n) => { const y = 48 + n * 96; g.fillStyle = C.g; B(10, y, 216, 88, `${k.toUpperCase()} ${st[k].active.toFixed(d)}`, `⇄ ${st[k].standby.toFixed(d)}`, () => sys.press(k + '.swap'), false, C.g); B(234, y, 74, 88, '−1', '', () => sys.adjust(k + '.standby', -1)); B(314, y, 74, 88, '+1', '', () => sys.adjust(k + '.standby', 1)); B(394, y, 74, 88, '−', '', () => sys.adjust(k + '.standby', -s)); B(474, y, 74, 88, '+', '', () => sys.adjust(k + '.standby', s)); });
    } else if (pg === 'xpdr') {
      ['OFF', 'SBY', 'ON', 'ALT'].forEach((m, k) => B(10 + k * 137, 48, 129, 70, m, '', () => sys.set('xpdr.mode', m), st.xpdr.mode === m)); g.fillStyle = C.g; g.font = font(46, 1); g.textAlign = 'center'; [1000, 100, 10, 1].forEach((d, k) => { const x = 10 + k * 105; B(x, 128, 97, 52, '▲', '', () => sys.adjust('xpdr.code', d)); g.fillStyle = C.g; g.font = font(46, 1); g.fillText(String(st.xpdr.code)[k], x + 48, 210); B(x, 240, 97, 52, '▼', '', () => sys.adjust('xpdr.code', -d)); }); B(434, 128, 115, 76, 'IDENT', '', () => sys.press('xpdr.ident'), r.xpdr.ident); B(434, 214, 115, 78, 'VFR', '1200', () => sys.set('xpdr.code', '1200'));
    } else if (pg === 'ap') {
      const on = r.ap?.on, la = r.ap?.lateral, ve = r.ap?.vertical, ar = r.ap?.armed || [];
      [['AP', () => sys.press('ap.AP'), on], ['HDG', () => sys.press('ap.HDG'), on && la === 'HDG'], ['NAV', () => sys.press('ap.NAV'), la === 'NAV' || ar.includes('NAV')], ['APR', () => sys.press('ap.APR'), la === 'APR' || ar.includes('APR')], ['ALT', () => sys.press('ap.ALT'), on && ve === 'ALT']].forEach(([t, a, o], k) => B(10 + k * 109, 48, 103, 78, t, '', a, !!o));
      [['HDG', d3(st.ap.hdgBug) + '°', (s) => sys.set('ap.hdgBug', w360(st.ap.hdgBug + s * 5))], ['ALT', st.ap.altTarget + ' ft', (s) => sys.set('ap.altTarget', st.ap.altTarget + s * 500)], ['V/S', st.ap.vsTarget + ' fpm', (s) => sys.set('ap.vsTarget', st.ap.vsTarget + s * 100)]].forEach(([t, v, a], k) => { const x = 10 + k * 182; g.fillStyle = C.d; g.font = font(19, 1); g.textAlign = 'center'; g.fillText(t, x + 87, 148); g.fillStyle = C.c; g.font = font(29, 1); g.fillText(v, x + 87, 178); B(x, 202, 84, 88, '−', '', () => a(-1)); B(x + 90, 202, 84, 88, '+', '', () => a(1)); });
    } else if (pg === 'baro') {
      g.fillStyle = C.c; g.font = font(48, 1); g.textAlign = 'center'; g.fillText(`${st.altimeter.baro.toFixed(2)} IN · ${Math.round(st.altimeter.baro * 33.8639)} hPa`, W / 2, 90); const s = (d) => () => sys.set('altimeter.baro', Math.round(clamp(st.altimeter.baro + d, 28.1, 31) * 100) / 100); B(10, 140, 128, 110, '−0.10', '', s(-0.1)); B(146, 140, 128, 110, '−0.01', '', s(-0.01)); B(286, 140, 128, 110, '+0.01', '', s(0.01)); B(422, 140, 128, 110, '+0.10', '', s(0.1)); B(180, 262, 200, 58, 'STD 29.92', '', () => sys.set('altimeter.baro', 29.92));
    } else [['BEACON', 'beacon'], ['NAV', 'nav'], ['STROBE', 'strobe'], ['LAND', 'landing'], ['TAXI', 'taxi']].forEach(([t, k], n) => B(10 + (n % 3) * 182, 52 + Math.floor(n / 3) * 120, 174, 108, t, st.lights[k] ? 'ON' : 'OFF', () => sys.toggle('lights.' + k), st.lights[k]));
    if (pg !== 'xpdr' && pg !== 'home') { g.fillStyle = C.d; }
  }

  button(i, u, v) { return this.gtc[i].buttons.find((b) => u >= b.x && u <= b.x + b.w && v >= b.y && v <= b.y + b.h) || null; }
  dispose() { for (const s of [this.pfd, this.mfd, this.stby, ...this.gtc]) s.tex.dispose(); }
}
