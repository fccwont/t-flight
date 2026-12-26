// Grob G 120TP displays (own drawing, laid out like the four portrait IDU-680 units of the real panel): PFD (left and right
// outer screens show the same picture), two multi-function displays with pages ENG / MAP / RAD, electronic standby, clock,
// magnetic compass. Canvas textures, at most one redrawn per frame. The attitude comes straight from the quaternion, so it
// stays correct inverted and through the vertical. Soft keys: key(screen, 'L' | 'R', row) -> { name, act } or null.
import * as THREE from 'three';

const DEG = Math.PI / 180, FT = 3.28084, NM = 1852, LB = 2.20462, HPA = 33.8639;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const w360 = (a) => ((a % 360) + 360) % 360, w180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const d3 = (a) => String(Math.round(w360(a)) || 360).padStart(3, '0');
const C = { w: '#f2f4f5', c: '#35e0f0', g: '#33e060', m: '#ff4df2', y: '#ffd93a', r: '#ff3b30', d: '#99a1a7', bg: '#04070a', box: 'rgba(8,11,14,.72)', line: '#3b444b' };
const font = (px, b = 0) => `${b ? '600 ' : ''}${px}px "Roboto Condensed","Arial Narrow",Arial,sans-serif`;
const RANGES = [2, 5, 10, 20, 40, 80], ROW = (k) => 892 * (0.0625 + 0.125 * k);
const hms = (t) => [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t) % 60].map((v) => String(v).padStart(2, '0')).join(':');
export const RADIOS = [['com1', 3, 0.025], ['com2', 3, 0.025], ['nav1', 2, 0.05], ['nav2', 2, 0.05]];

export class G120TPDisplays {
  constructor({ sys, fm, world, aniso = 8 }) {
    Object.assign(this, { sys, fm, world });
    this.range = [2, 2]; this.page = ['ENG', 'MAP']; this.radio = 0; this.t = 0; this.timer = 0; this.timing = false; this.gMax = this.gMin = 1;
    const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = aniso; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; return { cv, g: cv.getContext('2d'), tex, W: w, H: h, last: -9 }; };
    this.pfd = mk(640, 892); this.mfd = [mk(640, 892), mk(640, 892)]; this.stby = mk(288, 240); this.clock = mk(128, 84); this.comp = mk(192, 96);
    this.map = document.createElement('canvas'); this.map.width = this.map.height = 96; this.mapS = { row: 0, img: null, cx: 0, cz: 0, span: 0, ready: false };
    this.att = { pitch: 0, bank: 0 };
  }

  dirty() { this.pfd.last = this.mfd[0].last = this.mfd[1].last = -9; }

  update(dt, r) {
    if (!r) return;
    this.t += dt; if (this.timing) this.timer += dt;
    const [x, y, z, w] = this.fm.q; // nose vector (0, 0, -1) and the right wing in world axes
    this.att.pitch = Math.asin(clamp(-2 * (y * z - w * x), -1, 1)) / DEG;
    this.att.bank = Math.atan2(-2 * (x * y + w * z), 1 - 2 * (x * x + z * z)) / DEG;
    const gl = r.gload ?? 1; if (!this.fm.onGround) { this.gMax = Math.max(this.gMax, gl); this.gMin = Math.min(this.gMin, gl); }
    this.gs = (this.gs ?? gl) + (gl - (this.gs ?? gl)) * Math.min(1, dt * 8);
    const S = [[this.pfd, 0.045, () => this.drawPFD(r)], [this.stby, 0.12, () => this.drawSTBY(r)], [this.clock, 0.5, () => this.drawClock(r)], [this.comp, 0.15, () => this.drawCompass(r)], ...this.mfd.map((q, i) => [q, this.page[i] === 'MAP' ? 0.16 : 0.12, () => this.drawMFD(q, i, r)])];
    let best = null, late = 0;
    for (const s of S) { const o = (this.t - s[0].last) / s[1]; if (o > 1 && o > late) { late = o; best = s; } }
    if (best) { best[2](); best[0].last = this.t; best[0].tex.needsUpdate = true; }
    if (r.avionicsPowered && this.page.includes('MAP')) this._terrain();
  }

  // ---------- soft keys ----------
  key(scr, side, k) {
    const sys = this.sys, st = sys.state, K = (name, act, on = false) => ({ name, on, act: () => { act(); this.dirty(); } });
    if (scr === 0 || scr === 3) {
      if (side === 'L') return { 5: K('G RST', () => { this.gMax = this.gMin = this.fm.onGround ? 1 : this.gs || 1; }), 6: K(this.timing ? 'STOP' : 'TIMER', () => { this.timing = !this.timing; }, this.timing), 7: K('T RST', () => { this.timer = 0; }) }[k] || null;
      return { 5: K('STD', () => sys.press('altimeter.std')), 6: K('HDG SYNC', () => sys.set('ap.hdgBug', w360(Math.round(this._r?.heading || 0)))), 7: K('ALT SYNC', () => sys.set('ap.altTarget', Math.round((this._r?.altitude || 0) / 100) * 100)) }[k] || null;
    }
    const i = scr - 1, pg = this.page[i];
    if (side === 'L' && k < 3) { const p = ['ENG', 'MAP', 'RAD'][k]; return K(p, () => { this.page[i] = p; }, pg === p); }
    if (pg === 'MAP') return side === 'R' && k < 2 ? K(k ? 'RNG −' : 'RNG +', () => { this.range[i] = clamp(this.range[i] + (k ? -1 : 1), 0, RANGES.length - 1); }) : null;
    if (pg === 'RAD') {
      const [id, , step] = RADIOS[this.radio];
      if (side === 'L') return k >= 3 && k < 7 ? K(RADIOS[k - 3][0].toUpperCase(), () => { this.radio = k - 3; }, this.radio === k - 3) : K('IDENT', () => sys.press('xpdr.ident'));
      return [K('⇄', () => sys.press(id + '.swap')), K('+1', () => sys.adjust(id + '.standby', 1)), K('−1', () => sys.adjust(id + '.standby', -1)), K('+', () => sys.adjust(id + '.standby', step)), K('−', () => sys.adjust(id + '.standby', -step)),
        K('XPDR', () => { const M = ['SBY', 'ON', 'ALT']; sys.set('xpdr.mode', M[(M.indexOf(st.xpdr.mode) + 1) % 3]); }), K('VFR', () => sys.set('xpdr.code', '1200')), K('CRS', () => sys.set('nav1.obs', w360(st.nav1.obs + 10)))][k];
    }
    return null;
  }

  _keys(g, scr) {
    g.font = font(19, 1); g.textBaseline = 'middle';
    for (const side of ['L', 'R']) for (let k = 0; k < 8; k++) {
      const q = this.key(scr, side, k); if (!q) continue;
      const w = Math.max(44, g.measureText(q.name).width + 14), x = side === 'L' ? 2 : 638 - w, y = ROW(k);
      g.fillStyle = q.on ? '#0f4a52' : 'rgba(16,21,25,.86)'; g.fillRect(x, y - 15, w, 30); g.strokeStyle = q.on ? C.c : '#55616a'; g.lineWidth = 1.5; g.strokeRect(x, y - 15, w, 30); g.fillStyle = q.on ? '#dffaff' : C.w; g.textAlign = 'center'; g.fillText(q.name, x + w / 2, y + 1);
    }
  }

  _begin(s, on) { const { g, W, H } = s; g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.setLineDash([]); g.fillStyle = C.bg; g.fillRect(0, 0, W, H); return on; }

  // ---------- attitude (full ladder to +/-90 deg) ----------
  _attitude(g, x, y, w, h, cx, cy, ppd, r) {
    const { pitch, bank } = this.att, R = Math.hypot(w, h), ch = (s, dir, L) => { for (const q of [-1, 1]) { g.beginPath(); g.moveTo(q * L, s - dir * 26); g.lineTo(0, s); g.stroke(); } };
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(cx, cy); g.rotate(-bank * DEG);
    const Y = (p) => (pitch - p) * ppd, sky = g.createLinearGradient(0, Y(32), 0, Y(0)), gr = g.createLinearGradient(0, Y(0), 0, Y(-26));
    sky.addColorStop(0, '#1450a4'); sky.addColorStop(1, '#4f93d8'); gr.addColorStop(0, '#7b5a30'); gr.addColorStop(1, '#4f3819');
    g.fillStyle = sky; g.fillRect(-R, -R, 2 * R, Math.max(0, Y(0) + R)); g.fillStyle = gr; g.fillRect(-R, Y(0), 2 * R, Math.max(0, R - Y(0)));
    // runways of the airports around
    const P = this.fm.pos, hd = (r.trueHeading || 0) * DEG, sn = Math.sin(hd), cs = Math.cos(hd), f = ppd / DEG;
    if (Math.abs(pitch) < 25) for (const a of this.world?.airports || []) {
      if (Math.hypot(a.x - P[0], a.z - P[2]) > 18000) continue;
      for (const q of a.runways || []) {
        const rx = (q.x ?? a.x) - P[0], rz = (q.z ?? a.z) - P[2], h2 = q.heading * DEG, L = q.length / 2, W = (q.width || 30) / 2, dy = P[1] - (a.elev ?? 0), ux = Math.sin(h2), uz = -Math.cos(h2);
        const fc = rx * sn - rz * cs, fu = ux * sn - uz * cs; let t0 = -L, t1 = L; const nr = 25 + W;
        if (Math.abs(fu) > 1e-3) { const t = (nr - fc) / fu; if (fu > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); } else if (fc < nr) continue;
        if (t0 >= t1) continue;
        const c = [[t0, -W], [t0, W], [t1, W], [t1, -W]].map(([t, s]) => { const X = rx + ux * t - uz * s, Q = rz + uz * t + ux * s, fw = X * sn - Q * cs; return [((X * cs + Q * sn) / fw) * f, Y(0) + (dy / fw) * f, fw]; });
        if (c.some((p) => !(p[2] > 1))) continue;
        g.beginPath(); c.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = '#5c6064'; g.fill(); g.strokeStyle = '#e8e8e8'; g.lineWidth = 1; g.stroke();
      }
    }
    g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-R, Y(0)); g.lineTo(R, Y(0)); g.stroke();
    g.font = font(19, 1); g.textBaseline = 'middle';
    for (let p = -90; p <= 90; p += 2.5) {
      const yy = Y(p); if (!p || Math.abs(yy) > h * 0.42 || (Math.abs(p) > 30 && p % 5)) continue;
      const L = p % 10 === 0 ? 62 : p % 5 === 0 ? 34 : 14; g.beginPath(); if (p > 0) { g.moveTo(-L, yy); g.lineTo(L, yy); } else for (const s of [-1, 1]) { g.moveTo(s * L, yy); g.lineTo(s * L * 0.3, yy); } g.stroke();
      if (p % 10 === 0) { g.textAlign = 'right'; g.fillText(Math.abs(p), -L - 7, yy); g.textAlign = 'left'; g.fillText(Math.abs(p), L + 7, yy); }
    }
    g.strokeStyle = C.r; g.lineWidth = 5; for (const p of [45, 60, 75]) for (const s of [-1, 1]) if (Math.abs(Y(s * p)) < h) ch(Y(s * p), s, 34); // chevrons point back to the horizon
    g.restore();
  }

  _tape(g, x, y, w, h, v, per, major, minor, right, fmt) {
    g.fillStyle = 'rgba(10,14,18,.55)'; g.fillRect(x, y, w, h); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2; g.font = font(24); g.textBaseline = 'middle'; g.textAlign = right ? 'left' : 'right'; const c = y + h / 2, n = h / 2 / per;
    for (let q = Math.ceil((v - n) / minor) * minor; q <= v + n; q += minor) { if (q < 0 && !right) continue; const yy = c - (q - v) * per, M = Math.abs(q / major - Math.round(q / major)) < 1e-6, l = M ? 14 : 8; g.beginPath(); g.moveTo(right ? x : x + w, yy); g.lineTo(right ? x + l : x + w - l, yy); g.stroke(); if (M) g.fillText(fmt ? fmt(q) : q, right ? x + 19 : x + w - 19, yy + 1); }
    g.restore();
  }

  drawPFD(r) {
    this._r = r; const s = this.pfd, { g, W } = s, st = this.sys.state; if (!this._begin(s, r.powered)) return;
    const cx = 320, cy = 262, top = 38, bot = 512, v = r.vSpeeds || {}, bank = this.att.bank;
    this._attitude(g, 0, top, W, bot - top, cx, cy, 9.5, r);
    const box = (x, y, w, h, t, col, px = 24, al = 'center') => { g.fillStyle = '#05080a'; g.strokeStyle = '#cfd4d7'; g.lineWidth = 1.5; g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); g.fillStyle = col; g.font = font(px, 1); g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, al === 'center' ? x + w / 2 : x + w - 6, y + h / 2 + 1); };
    // bank scale + slip
    g.save(); g.translate(cx, cy); g.save(); g.rotate(-bank * DEG); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 172, -150 * DEG, -30 * DEG); g.stroke();
    for (const a of [10, 20, 30, 45, 60]) for (const q of [-1, 1]) { const t = (-90 + q * a) * DEG, l = a % 30 ? 10 : 18; g.beginPath(); g.moveTo(Math.cos(t) * 172, Math.sin(t) * 172); g.lineTo(Math.cos(t) * (172 + l), Math.sin(t) * (172 + l)); g.stroke(); }
    g.beginPath(); g.moveTo(0, -172); g.lineTo(-9, -187); g.lineTo(9, -187); g.fill(); g.restore();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -170); g.lineTo(-10, -154); g.lineTo(10, -154); g.fill(); g.fillRect(-11 + clamp(r.slip || 0, -1.6, 1.6) * 16, -151, 22, 5);
    if (r.ap?.on) { const e = r.ap.lateral === 'HDG' ? w180(st.ap.hdgBug - r.heading) : r.ap.lateral === 'ROL' ? 0 : (r.nav1?.cdi || 0) * 20, vs = r.ap.vertical === 'VS' ? st.ap.vsTarget : r.ap.vertical === 'ALT' ? ((r.ap.altHold ?? r.altitude) - r.altitude) * 4 : r.vsi, b = clamp(clamp(e * 1.2, -25, 25) - bank, -25, 25), p = clamp((vs - r.vsi) / 200, -5, 5); g.save(); g.translate(0, -p * 9.5); g.rotate(b * DEG); g.fillStyle = C.m; for (const q of [-1, 1]) { g.beginPath(); g.moveTo(0, -3); g.lineTo(q * 90, 26); g.lineTo(q * 90, 34); g.lineTo(0, 5); g.fill(); } g.restore(); }
    g.fillStyle = '#ffe100'; g.strokeStyle = '#000'; g.lineWidth = 1.2; for (const q of [-1, 1]) { g.beginPath(); g.moveTo(0, 0); g.lineTo(q * 80, 32); g.lineTo(q * 48, 32); g.closePath(); g.fill(); g.stroke(); g.fillRect(q * 128 - 22, -4, 44, 8); g.strokeRect(q * 128 - 22, -4, 44, 8); }
    if (r.gs > 30) { const V = this.fm.vel, gam = Math.atan2(V[1], Math.hypot(V[0], V[2])) / DEG, a = -bank * DEG, px = clamp(w180(r.track - r.trueHeading), -14, 14) * 9.5, py = (this.att.pitch - gam) * 9.5, u = px * Math.cos(a) - py * Math.sin(a), q = px * Math.sin(a) + py * Math.cos(a); if (Math.abs(q) < 215 && Math.abs(u) < 170) { g.strokeStyle = C.g; g.lineWidth = 3; g.beginPath(); g.arc(u, q, 8, 0, 7); g.moveTo(u - 22, q); g.lineTo(u - 8, q); g.moveTo(u + 8, q); g.lineTo(u + 22, q); g.moveTo(u, q - 8); g.lineTo(u, q - 17); g.stroke(); } }
    g.restore();
    // ---- airspeed
    const ax = 8, aw = 84, ay = 74, ah = 376, ac = ay + ah / 2, per = 3.6, ias = Math.max(0, r.ias); this._tape(g, ax, ay, aw, ah, ias, per, 20, 10, false);
    const band = (a, b, col, wd, off = 0) => { const y1 = clamp(ac - (b - ias) * per, ay, ay + ah), y2 = clamp(ac - (a - ias) * per, ay, ay + ah); if (y2 > y1) { g.fillStyle = col; g.fillRect(ax + aw - wd - off, y1, wd, y2 - y1); } };
    band(0, v.vs0 ?? 57, C.r, 6); band(v.vs ?? 72, 162, C.g, 6); band(162, v.vmo ?? 235, C.y, 6); band(v.vmo ?? 235, 600, C.r, 6); band(v.vs0 ?? 57, v.vfe?.[2] ?? 113, '#fff', 4, 6);
    const oS = ias > (v.vmo ?? 235) || r.overspeed; box(ax, ac - 23, 72, 46, ias < 20 ? '---' : Math.round(ias), oS || r.stallWarning ? C.r : C.w, 34);
    box(ax, ay + ah, aw, 28, `TAS ${Math.round(r.tas)}`, C.w, 19); box(ax, ay + ah + 30, aw, 28, `GS ${Math.round(r.gs)}`, C.m, 19); box(ax, ay - 32, aw, 30, 'KIAS', C.d, 18);
    // ---- altitude, vertical speed
    const lx = 500, lw = 94, alt = r.altitude, pa = 0.38; this._tape(g, lx, ay, lw, ah, alt, pa, 100, 20, true);
    const by = clamp(ac - (st.ap.altTarget - alt) * pa, ay, ay + ah); g.fillStyle = C.c; g.beginPath(); g.moveTo(lx, by); g.lineTo(lx + 9, by - 9); g.lineTo(lx + 9, by - 17); g.lineTo(lx - 3, by - 17); g.lineTo(lx - 3, by + 17); g.lineTo(lx + 9, by + 17); g.lineTo(lx + 9, by + 9); g.fill();
    const rad = r.agl * FT; if (rad < 1000) { const gy = clamp(ac + rad * pa, ay, ay + ah); g.fillStyle = 'rgba(150,100,40,.7)'; g.fillRect(lx, gy, lw, ay + ah - gy); }
    box(lx + 6, ac - 23, lw - 6, 46, String(Math.round(alt / 10) * 10), C.w, 30, 'right'); box(lx, ay - 32, lw, 30, String(st.ap.altTarget), C.c, 22); box(lx, ay + ah, lw, 28, `${Math.round(st.altimeter.baro * HPA)} hPa`, C.c, 19); box(lx, ay + ah + 30, lw, 28, `${st.altimeter.baro.toFixed(2)} in`, C.c, 19);
    const vx = lx + lw + 2, vv = clamp(r.vsi, -6000, 6000), vy = (q) => ac - Math.sign(q) * Math.pow(Math.abs(q) / 6000, 0.6) * (ah / 2 - 18);
    g.fillStyle = 'rgba(10,14,18,.55)'; g.fillRect(vx, ay, 42, ah); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2; g.font = font(16); g.textAlign = 'left'; for (const q of [500, 1000, 2000, 4000, 6000]) for (const k of [-1, 1]) { const yy = vy(q * k); g.beginPath(); g.moveTo(vx, yy); g.lineTo(vx + 8, yy); g.stroke(); if (q >= 1000) g.fillText(q / 1000, vx + 12, yy + 1); }
    g.strokeStyle = C.g; g.lineWidth = 5; g.beginPath(); g.moveTo(vx + 3, ac); g.lineTo(vx + 3, vy(vv)); g.stroke(); if (Math.abs(vv) > 200) { g.fillStyle = C.g; g.font = font(18, 1); g.textAlign = 'right'; g.fillText(Math.round(vv / 100) * 100, 638, vv > 0 ? ay + 12 : ay + ah - 10); }
    if (r.stallWarning) { g.fillStyle = C.r; g.fillRect(cx - 62, cy - 116, 124, 34); g.fillStyle = '#fff'; g.font = font(26, 1); g.textAlign = 'center'; g.fillText('STALL', cx, cy - 98); }
    // ---- ball: large and simple, the instrument that matters in aerobatics and spins
    g.fillStyle = '#0b0f12'; g.fillRect(cx - 92, 480, 184, 32); g.strokeStyle = '#aeb6bb'; g.lineWidth = 1.5; g.strokeRect(cx - 92, 480, 184, 32); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + clamp(r.slip || 0, -1.8, 1.8) * 42, 496, 12, 0, 7); g.fill(); g.beginPath(); g.moveTo(cx - 16, 481); g.lineTo(cx - 16, 511); g.moveTo(cx + 16, 481); g.lineTo(cx + 16, 511); g.stroke();
    // ---- HSI
    g.fillStyle = '#0a0e11'; g.fillRect(0, bot, W, 892 - bot); g.fillStyle = C.line; g.fillRect(0, bot, W, 2);
    const hx = 320, hy = 716, hr = 136, hdg = r.heading, n1 = r.nav1 || {}; g.save(); g.translate(hx, hy); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2;
    for (let a = 0; a < 360; a += 10) { const q = (a - hdg - 90) * DEG, l = a % 30 ? 9 : 15; g.beginPath(); g.moveTo(Math.cos(q) * hr, Math.sin(q) * hr); g.lineTo(Math.cos(q) * (hr - l), Math.sin(q) * (hr - l)); g.stroke(); if (a % 30 === 0) { g.save(); g.rotate((a - hdg) * DEG); g.font = font(24, 1); g.textAlign = 'center'; g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] || a / 10, 0, -hr + 30); g.restore(); } }
    g.save(); g.rotate((st.ap.hdgBug - hdg) * DEG); g.fillStyle = C.c; g.beginPath(); g.moveTo(-14, -hr - 2); g.lineTo(-14, -hr + 10); g.lineTo(-6, -hr + 10); g.lineTo(0, -hr + 1); g.lineTo(6, -hr + 10); g.lineTo(14, -hr + 10); g.lineTo(14, -hr - 2); g.fill(); g.restore();
    const crs = n1.isLoc ? n1.course : st.nav1.obs; g.save(); g.rotate((crs - hdg) * DEG); g.strokeStyle = g.fillStyle = C.g; g.lineWidth = 4; g.beginPath(); g.moveTo(0, 98); g.lineTo(0, 56); g.moveTo(0, -56); g.lineTo(0, -86); g.stroke(); g.beginPath(); g.moveTo(0, -102); g.lineTo(-10, -82); g.lineTo(10, -82); g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; for (const q of [-2, -1, 1, 2]) { g.beginPath(); g.arc(q * 22, 0, 4, 0, 7); g.stroke(); }
    if (n1.valid) { g.strokeStyle = C.g; g.lineWidth = 5; const q = clamp(n1.cdi || 0, -1, 1) * 44; g.beginPath(); g.moveTo(q, -50); g.lineTo(q, 50); g.stroke(); if (!n1.isLoc) { const k = n1.from || n1.flag === 'FROM' ? 1 : -1; g.beginPath(); g.moveTo(52, k * 30); g.lineTo(44, k * 14); g.lineTo(60, k * 14); g.fill(); } } g.restore();
    if (r.gps?.valid) { g.save(); g.rotate((r.gps.brg - hdg) * DEG); g.strokeStyle = C.m; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -hr + 18); g.lineTo(-8, -hr + 34); g.moveTo(0, -hr + 18); g.lineTo(8, -hr + 34); g.moveTo(0, -hr + 18); g.lineTo(0, -62); g.stroke(); g.restore(); }
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -18); g.lineTo(4, -4); g.lineTo(20, 5); g.lineTo(4, 4); g.lineTo(8, 16); g.lineTo(-8, 16); g.lineTo(-4, 4); g.lineTo(-20, 5); g.lineTo(-4, -4); g.fill(); g.restore();
    box(hx - 36, hy - hr - 38, 72, 32, d3(hdg) + '°', C.w, 25);
    // g load, angle of attack
    const G = this.gs ?? 1; g.textAlign = 'left'; g.fillStyle = C.d; g.font = font(19, 1); g.fillText('G', 12, 538); g.fillStyle = G > 6 || G < -4 ? C.r : G > 5 || G < -3 ? C.y : C.w; g.font = font(42, 1); g.fillText((G < 0 ? '−' : '+') + Math.abs(G).toFixed(1), 32, 546); g.font = font(20, 1); g.fillStyle = this.gMax > 6 ? C.r : C.c; g.fillText(`MAX +${this.gMax.toFixed(1)}`, 12, 578); g.fillStyle = this.gMin < -4 ? C.r : C.c; g.fillText(`MIN ${this.gMin < 0 ? '−' : '+'}${Math.abs(this.gMin).toFixed(1)}`, 100, 578);
    g.textAlign = 'right'; g.fillStyle = C.g; g.font = font(20, 1); g.fillText(`NAV1 ${st.nav1.active.toFixed(2)} ${n1.ident || ''}`, 630, 532); g.fillText(n1.dme != null ? `DME ${n1.dme.toFixed(1)} NM` : n1.valid && n1.distance ? `${(n1.distance / NM).toFixed(1)} NM` : `CRS ${d3(crs)}°`, 630, 556); if (r.gps?.valid) { g.fillStyle = C.m; g.fillText(`${r.gps.id} ${r.gps.dist.toFixed(1)} NM`, 630, 580); }
    if (n1.gsValid) { const gx = 478, gy = hy; g.strokeStyle = '#fff'; g.lineWidth = 2; for (const q of [-2, -1, 1, 2]) { g.beginPath(); g.arc(gx, gy + q * 40, 4, 0, 7); g.stroke(); } g.fillStyle = C.g; const q = gy - clamp(n1.gs || 0, -1, 1) * 80; g.beginPath(); g.moveTo(gx, q - 11); g.lineTo(gx + 9, q); g.lineTo(gx, q + 11); g.lineTo(gx - 9, q); g.fill(); }
    const wn = this._wind(r); g.fillStyle = C.w; g.font = font(20, 1); g.textAlign = 'left'; if (wn) g.fillText(`RÜZGÂR ${d3(wn[0])}/${Math.round(wn[1])}`, 90, 868); g.textAlign = 'right'; g.fillStyle = C.w; g.fillText(hms(this.timer), 180, ROW(6) + 1); g.fillStyle = C.c; g.fillText(`HDG ${d3(st.ap.hdgBug)}`, 548, 868);
    // top bar: autopilot modes
    g.fillStyle = '#0a0e11'; g.fillRect(0, 0, W, top); g.fillStyle = C.line; g.fillRect(0, top - 1, W, 1); g.font = font(22, 1); g.textAlign = 'center';
    if (r.ap?.on) { g.fillStyle = C.g; g.fillText(r.ap.lateral, 220, 20); g.fillText('AP', 320, 20); g.fillText(r.ap.vertical + (r.ap.vertical === 'VS' ? ` ${st.ap.vsTarget}` : ''), 430, 20); g.fillStyle = '#fff'; g.font = font(17); g.fillText((r.ap.armed || []).join(' '), 560, 20); } else { g.fillStyle = C.d; g.fillText('AP OFF', 320, 20); }
    const al = this.alerts(r).filter((q) => q[1] > 0)[0]; if (al) { g.textAlign = 'left'; g.font = font(20, 1); g.fillStyle = al[1] > 1 ? C.r : C.y; g.fillText(al[0], 10, 20); }
    if (!r.avionicsPowered) { g.fillStyle = 'rgba(4,7,10,.9)'; g.fillRect(cx - 120, 440, 240, 34); g.fillStyle = C.y; g.font = font(21, 1); g.textAlign = 'center'; g.fillText('AVIONICS OFF', cx, 458); }
    this._keys(g, 0);
  }

  _wind(r) { const w = this.sys.wind; if (!Array.isArray(w)) return null; const s = Math.hypot(w[0], w[2]) * 1.94384; return s < 1 ? null : [w360(Math.atan2(-w[0], w[2]) / DEG), s]; }

  alerts(r) {
    const a = r.annunciators || {}, st = this.sys.state, out = [], q = (c, t, k) => c && out.push([t, k]), run = r.engineRunning;
    q(a.gearHorn, 'GEAR', 2); q(a.overspeed, 'OVERSPEED', 2); q(run && a.oilPress, 'OIL PRESS', 2); q(r.torque > 101, 'TORQUE', 2); q(!run, 'ENGINE OFF', 1); q(r.torque > 86, 'TRQ > MCP', 1); q(a.lowVolts, 'LOW VOLTS', 1); q(run && a.gen1, 'GENERATOR', 1);
    q(a.lowFuelL || a.lowFuelR, 'FUEL LOW', 1); q(!st.fuel.pump && run, 'FUEL PUMP OFF', 1); q(this.ac && this.ac.canopy > 0.01, 'CANOPY OPEN', 1); q(!st.pitotHeat && r.oat < 5, 'PITOT HEAT OFF', 1); q(a.ign1, 'IGNITION', 0); q(a.start1, 'STARTER', 0); q(st.electrical.ext, 'EXT POWER', 0); q(this.fm.controls.parkingBrake, 'PARK BRAKE', 0); q(r.reverse > 0.02, 'REVERSE', 0); q(st.pitotHeat, 'PITOT HEAT', 0);
    return out;
  }

  // ---------- multi-function displays ----------
  drawMFD(s, i, r) {
    const { g, W, H } = s; if (!this._begin(s, r.powered)) return;
    if (!r.avionicsPowered && this.page[i] !== 'ENG') { g.fillStyle = C.y; g.font = font(26, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('AVIONICS OFF', W / 2, H / 2); this._keys(g, i + 1); return; }
    this[this.page[i] === 'MAP' ? '_map' : this.page[i] === 'RAD' ? '_radio' : '_engine'](g, i, r); this._keys(g, i + 1);
  }

  _arc(g, x, y, R, t, unit, v, max, amber, red, dg = 0) {
    const a0 = 140 * DEG, a1 = 400 * DEG, f = (q) => a0 + clamp(q / max, 0, 1) * (a1 - a0), k = R / 90, col = v > red ? C.r : v > amber ? C.y : C.w;
    const A = (p, q, c, w, d = 0) => { if (q <= p) return; g.strokeStyle = c; g.lineWidth = w * k; g.beginPath(); g.arc(x, y, R - d, f(p), f(q)); g.stroke(); };
    A(0, max, '#20272c', 14); A(0, amber, '#1f8a3f', 5, -4 * k); A(amber, red, C.y, 5, -4 * k); A(red, max, C.r, 5, -4 * k); A(0, v, col === C.w ? '#dfe5e8' : col, 12, 1);
    const q = f(red); g.strokeStyle = C.r; g.lineWidth = 4; g.beginPath(); g.moveTo(x + Math.cos(q) * (R - 14 * k), y + Math.sin(q) * (R - 14 * k)); g.lineTo(x + Math.cos(q) * (R + 9 * k), y + Math.sin(q) * (R + 9 * k)); g.stroke();
    g.textAlign = 'center'; g.fillStyle = col; g.font = font(46 * k, 1); g.fillText(v.toFixed(dg), x, y + 2); g.fillStyle = C.d; g.font = font(21 * k, 1); g.fillText(unit, x, y + 32 * k); g.fillStyle = C.w; g.font = font(24 * k, 1); g.fillText(t, x, y + 64 * k);
  }

  _engine(g, i, r) {
    const st = this.sys.state, fm = this.fm; g.textBaseline = 'middle';
    this._arc(g, 205, 116, 92, 'TORQUE', '%', r.torque || 0, 110, 84.5, 100); this._arc(g, 435, 116, 92, 'TOT', '°C', r.tot || 0, 1000, 752, 810);
    this._arc(g, 205, 306, 78, 'Ng', '%', r.ng || 0, 110, 103, 105, 1); this._arc(g, 435, 306, 78, 'PROP', 'RPM', r.np || 0, 2300, 2030.5, 2090);
    const hr = (y, t) => { g.fillStyle = C.line; g.fillRect(74, y, 492, 1); g.font = font(18, 1); g.textAlign = 'left'; g.fillStyle = '#b9c0c4'; g.fillText(t, 76, y + 15); }, val = (x, y, a, b, col = C.w) => { g.font = font(20, 1); g.textAlign = 'left'; g.fillStyle = C.d; g.fillText(a, x, y); g.textAlign = 'right'; g.fillStyle = col; g.font = font(23, 1); g.fillText(b, x + 228, y); };
    hr(396, 'OIL · FUEL FLOW'); const op = +r.oilPress[0], ot = r.oilTempC[0]; val(76, 436, 'OIL PRESS', `${Math.round(op)} psi`, r.engineRunning ? (op < 50 ? C.r : C.g) : C.w); val(76, 466, 'OIL TEMP', `${Math.round(ot)} °C`, ot > 107 ? C.r : C.g); val(336, 436, 'FUEL FLOW', `${Math.round(r.fuelFlowPph[0] / LB)} kg/h`); val(336, 466, 'OAT', `${Math.round(r.oat)} °C`);
    hr(490, 'FUEL kg'); const cap = 275 / 2, L = r.fuelLeftLbs / LB, R = r.fuelRightLbs / LB; [[L, 76, 'L'], [R, 336, 'R']].forEach(([q, x, n]) => { g.fillStyle = '#1b2227'; g.fillRect(x + 26, 522, 140, 22); g.fillStyle = q < 25 ? C.y : C.g; g.fillRect(x + 26, 522, 140 * clamp(q / cap, 0, 1), 22); g.textAlign = 'left'; g.fillStyle = C.d; g.font = font(20, 1); g.fillText(n, x, 534); g.textAlign = 'right'; g.fillStyle = C.w; g.font = font(23, 1); g.fillText(Math.round(q), x + 228, 534); }); const ff = r.fuelFlowPph[0] / LB; val(76, 570, 'TOTAL', `${Math.round(L + R)} kg`); val(336, 570, 'ENDURANCE', ff > 15 ? `${Math.floor((L + R) / ff)}:${String(Math.floor((((L + R) / ff) % 1) * 60)).padStart(2, '0')}` : '--:--');
    hr(594, 'ELECTRICAL'); val(76, 632, 'BUS', `${r.volts.toFixed(1)} V`, r.volts < 24.5 ? C.y : C.g); val(336, 632, 'GEN', `${Math.round((r.genAmps[0] || 0) + (r.genAmps[1] || 0))} A`, r.genOnline[0] ? C.g : C.y);
    hr(656, 'FLAPS · TRIM · GEAR'); const f = fm.flap || 0, n = f < 0.03 ? 'UP' : Math.abs(f - 0.5) < 0.03 ? 'T/O' : f > 0.97 ? 'LDG' : '//'; val(76, 696, 'FLAPS', n, n === '//' ? C.y : C.g);
    g.fillStyle = C.d; g.font = font(20, 1); g.textAlign = 'left'; g.fillText('TRIM', 76, 728); g.fillStyle = '#1b2227'; g.fillRect(150, 720, 154, 14); g.fillStyle = C.g; g.fillRect(150 + 77 + 0.1 * 77 - 14, 720, 28, 14); g.fillStyle = '#fff'; const tx = 227 + (fm.controls.trim || 0) * 77; g.beginPath(); g.moveTo(tx, 733); g.lineTo(tx - 7, 716); g.lineTo(tx + 7, 716); g.fill();
    for (let k = 0; k < 3; k++) { const x = [450, 390, 510][k], y = [694, 726, 726][k], d = r.gear.green[k], t = !d && r.gear.posEach[k] > 0.02; g.beginPath(); g.arc(x, y, 14, 0, 7); g.lineWidth = 2.5; g.strokeStyle = d ? C.g : t ? C.r : C.d; g.stroke(); if (d) { g.fillStyle = C.g; g.fill(); } }
    hr(754, 'CAS'); this.alerts(r).slice(0, 8).forEach(([t, k], q) => { g.textAlign = 'left'; g.font = font(21, 1); g.fillStyle = k > 1 ? C.r : k ? C.y : C.w; g.fillText(t, 76 + (q % 2) * 260, 790 + Math.floor(q / 2) * 25); });
  }

  _terrain() { // a few raster rows per frame
    const S = this.mapS, n = 96, rg = Math.max(...this.page.map((p, i) => (p === 'MAP' ? RANGES[this.range[i]] : 0))), span = rg * NM * 3.4, P = this.fm.pos, wd = this.world; if (!wd?.groundAt) return;
    if (!S.img) { S.img = new ImageData(n, n); S.span = 0; }
    if (S.row === 0) { if (S.ready && S.span === span && Math.hypot(P[0] - S.cx, P[2] - S.cz) < span * 0.08) return; S.ncx = P[0]; S.ncz = P[2]; S.nspan = span; }
    for (let k = 0; k < 3 && S.row < n; k++, S.row++) for (let i = 0; i < n; i++) {
      const x = S.ncx + ((i + 0.5) / n - 0.5) * S.nspan, z = S.ncz + ((S.row + 0.5) / n - 0.5) * S.nspan; let q = null; try { q = wd.groundAt(x, z); } catch { /* tile not loaded */ }
      const h = q?.height ?? 0, wet = !q || q.water || h < 0.2, t = clamp(h / 900, 0, 1); S.img.data.set([...(wet ? [18, 50, 88] : [44 + 96 * t, 74 + 26 * t, 38 + 14 * t]), 255], (S.row * n + i) * 4);
    }
    if (S.row >= n) { this.map.getContext('2d').putImageData(S.img, 0, 0); S.row = 0; S.cx = S.ncx; S.cz = S.ncz; S.span = S.nspan; S.ready = true; }
  }

  _map(g, i, r) { // heading up
    const W = 640, H = 892, cx = 320, cy = 560, R = 262, rng = RANGES[this.range[i]], ppm = R / (rng * NM), P = this.fm.pos, hd = r.trueHeading * DEG, st = this.sys.state, S = this.mapS;
    g.save(); g.fillStyle = '#123258'; g.fillRect(0, 0, W, H); g.translate(cx, cy); g.rotate(-hd);
    if (S.ready) { const s = S.span * ppm; g.imageSmoothingEnabled = true; g.drawImage(this.map, (S.cx - P[0]) * ppm - s / 2, (S.cz - P[2]) * ppm - s / 2, s, s); }
    const at = (x, z) => [(x - P[0]) * ppm, (z - P[2]) * ppm], label = (x, y, t, col, px = 18) => { g.save(); g.translate(x, y); g.rotate(hd); g.font = font(px, 1); g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(t, 12, 0); g.fillStyle = col; g.fillText(t, 12, 0); g.restore(); };
    for (const a of this.world?.airports || []) { const [x, y] = at(a.x, a.z); if (Math.hypot(x, y) > 700) continue; g.strokeStyle = '#e9edf0'; for (const q of a.runways || []) { const [u, v] = at(q.x ?? a.x, q.z ?? a.z), h = q.heading * DEG, L = (q.length / 2) * ppm; if (L < 4) continue; g.lineWidth = Math.max(2.5, (q.width || 30) * ppm); g.beginPath(); g.moveTo(u - Math.sin(h) * L, v + Math.cos(h) * L); g.lineTo(u + Math.sin(h) * L, v - Math.cos(h) * L); g.stroke(); } g.strokeStyle = C.c; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 7, 0, 7); g.stroke(); label(x, y, a.id, C.c); }
    for (const q of this.world?.navaids || []) { if (!/VOR|NDB/.test(q.type || '')) continue; const [x, y] = at(q.x, q.z); if (Math.hypot(x, y) > 700) continue; g.strokeStyle = /VOR/.test(q.type) ? '#7fe08d' : '#d78be0'; g.lineWidth = 2; g.beginPath(); for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; g[k ? 'lineTo' : 'moveTo'](x + 8 * Math.cos(a), y + 8 * Math.sin(a)); } g.closePath(); g.stroke(); if (rng <= 40) label(x, y, q.id || '', '#9fe8aa', 16); }
    if (r.gps?.valid) { const b = r.gps.brg * DEG, d = r.gps.dist * NM * ppm; g.strokeStyle = C.m; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(b) * d, -Math.cos(b) * d); g.stroke(); } g.restore();
    g.save(); g.translate(cx, cy); g.strokeStyle = g.fillStyle = '#e4e8ea'; g.lineWidth = 1.8; g.beginPath(); g.arc(0, 0, R, 0, 7); g.stroke(); g.setLineDash([5, 7]); g.beginPath(); g.arc(0, 0, R / 2, 0, 7); g.stroke(); g.setLineDash([]); g.textBaseline = 'middle';
    for (let a = 0; a < 360; a += 10) { g.save(); g.rotate((a - r.heading) * DEG); g.beginPath(); g.moveTo(0, -R); g.lineTo(0, -R + (a % 30 ? 8 : 15)); g.stroke(); if (a % 30 === 0) { g.font = font(22, 1); g.textAlign = 'center'; g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[a] || a / 10, 0, -R + 30); } g.restore(); }
    g.save(); g.rotate((st.ap.hdgBug - r.heading) * DEG); g.fillStyle = C.c; g.fillRect(-12, -R - 7, 24, 7); g.restore(); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.beginPath(); for (const [x, y] of [[0, -20], [4, -5], [24, 4], [4, 5], [9, 17], [-9, 17], [-4, 5], [-24, 4], [-4, -5]]) g.lineTo(x, y); g.closePath(); g.fill(); g.stroke(); g.restore();
    const tag = (x, y, w, t, col) => { g.fillStyle = C.box; g.fillRect(x, y, w, 30); g.fillStyle = col; g.font = font(21, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x + w / 2, y + 16); };
    tag(cx - 34, cy - R - 38, 68, d3(r.heading) + '°', C.w); tag(W - 100, H - 38, 92, `${rng} NM`, C.w); tag(8, H - 38, 110, `GS ${Math.round(r.gs)}`, C.m); if (r.gps?.valid) tag(cx - 140, 14, 280, `${r.gps.id}  ${r.gps.dist.toFixed(1)} NM  ${d3(r.gps.brg)}°  ${r.gps.eteText || ''}`, C.m);
  }

  _radio(g, i, r) {
    const st = this.sys.state; g.textBaseline = 'middle';
    RADIOS.forEach(([k, d], n) => { const y = ROW(n + 3), on = this.radio === n; g.fillStyle = on ? '#12232a' : '#0c1114'; g.fillRect(84, y - 46, 472, 92); g.strokeStyle = on ? C.c : C.line; g.lineWidth = 2; g.strokeRect(84, y - 46, 472, 92); g.textAlign = 'left'; g.fillStyle = C.d; g.font = font(21, 1); g.fillText(k.toUpperCase(), 100, y - 24); g.font = font(42, 1); g.fillStyle = C.g; g.fillText(st[k].active.toFixed(d), 100, y + 14); g.textAlign = 'right'; g.fillStyle = on ? C.c : C.w; g.fillText(st[k].standby.toFixed(d), 540, y + 14); g.font = font(18, 1); g.fillStyle = C.d; g.fillText('STBY', 540, y - 24); });
    g.fillStyle = '#0c1114'; g.fillRect(84, 190, 472, 116); g.strokeStyle = C.line; g.strokeRect(84, 190, 472, 116); g.textAlign = 'left'; g.fillStyle = C.d; g.font = font(21, 1); g.fillText('XPDR', 100, 214); g.fillStyle = C.g; g.font = font(54, 1); g.fillText(st.xpdr.code, 100, 262); g.textAlign = 'right'; g.font = font(34, 1); g.fillText(`${r.xpdr.mode}${r.xpdr.ident ? '  ID' : ''}`, 540, 262);
    g.fillStyle = C.w; g.font = font(26, 1); g.textAlign = 'center'; g.fillText('RADIO · TRANSPONDER', 320, 40); g.fillStyle = C.d; g.font = font(20, 1); g.fillText(`CRS ${d3(st.nav1.obs)}°`, 320, 868);
  }

  // ---------- standby, clock, compass ----------
  drawSTBY(r) {
    const s = this.stby, { g, W, H } = s; if (!this._begin(s, r.powered)) return; const { pitch, bank } = this.att;
    g.save(); g.beginPath(); g.rect(58, 26, 158, 188); g.clip(); g.translate(137, 120); g.rotate(-bank * DEG); g.translate(0, pitch * 3.6); g.fillStyle = '#1f6fc4'; g.fillRect(-300, -700, 600, 700); g.fillStyle = '#6b4a22'; g.fillRect(-300, 0, 600, 700); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-300, 0); g.lineTo(300, 0); for (let p = 10; p <= 80; p += 10) for (const q of [-1, 1]) { g.moveTo(-20, q * p * 3.6); g.lineTo(20, q * p * 3.6); } g.stroke(); g.restore();
    g.fillStyle = '#ffe100'; g.fillRect(88, 118, 32, 5); g.fillRect(154, 118, 32, 5); g.fillRect(134, 117, 7, 7); this._tape(g, 0, 26, 58, 188, Math.max(0, r.ias), 2.1, 20, 10, false); this._tape(g, 216, 26, 72, 188, r.altitude, 0.2, 200, 100, true, (q) => q / 100);
    const b = (x, w, t) => { g.fillStyle = '#000'; g.fillRect(x, 103, w, 34); g.strokeStyle = '#ccc'; g.lineWidth = 1.5; g.strokeRect(x, 103, w, 34); g.fillStyle = C.w; g.font = font(26, 1); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x + w / 2, 121); }; b(1, 56, Math.round(r.ias)); b(212, 75, Math.round(r.altitude / 10) * 10);
    g.fillStyle = '#000'; g.fillRect(0, 0, W, 25); g.fillRect(0, 215, W, 25); g.fillStyle = C.c; g.font = font(20, 1); g.fillText(`${Math.round(this.sys.state.altimeter.baro * HPA)} hPa`, 236, 13); g.fillStyle = C.w; g.fillText(d3(r.heading) + '°', 137, 228);
  }

  drawClock(r) { const s = this.clock, { g, W, H } = s; this._begin(s, 1); g.fillStyle = '#868d80'; g.fillRect(0, 0, W, H); g.fillStyle = '#14170f'; g.textAlign = 'center'; g.textBaseline = 'middle'; const h = this.world?.timeOfDay ?? this.world?.sky?.hour ?? new Date().getHours() + new Date().getMinutes() / 60, m = Math.floor((h % 1) * 60); g.font = font(42, 1); g.fillText(`${String(Math.floor(h) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`, W / 2, 30); g.font = font(24, 1); g.fillText(hms(this.timer), W / 2, 66); }

  drawCompass(r) { const s = this.comp, { g, W, H } = s; this._begin(s, 1); g.fillStyle = '#15171a'; g.fillRect(0, 0, W, H); const h = r.compass ?? r.heading; g.fillStyle = g.strokeStyle = '#e8e6da'; g.lineWidth = 3; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(38, 1); for (let a = -60; a <= 60; a += 10) { const q = Math.round(h / 10) * 10 + a, x = W / 2 - w180(q - h) * 2.4, n = w360(q); g.beginPath(); g.moveTo(x, H); g.lineTo(x, H - (n % 30 ? 16 : 28)); g.stroke(); if (n % 30 === 0) g.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[n] || n / 10, x, 36); } g.fillStyle = '#e0601c'; g.fillRect(W / 2 - 2, 0, 4, H); }

  dispose() { for (const s of [this.pfd, ...this.mfd, this.stby, this.clock, this.comp]) s.tex.dispose(); }
}
