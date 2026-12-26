// B-2A display pages (2-D canvas), same interface as mfd.js (draw / osbHit) and built on its primitives.
// Per crew member the real panel has four 6" colour MFDs in a T (docs/B2_COCKPIT.md): EICAS | PFD | FCS on top, HSD
// below. Pages here:
//   PFD    EADI: attitude, bank scale, CAS / ALT tapes, heading tape, autopilot mode line
//   HSD    horizontal situation: triangle own-ship, compass rose, airports, enemy bases + flak rings, steering line,
//          CCIP impact point when the bays are open
//   EICAS  4x F118: N2 dials, EGT / FF / oil per engine, lever position, fuel, alert list (warning / caution / status)
//   FCS    flying wing planform with the 3 elevons per side, GLAS (beaver tail) and the split drag rudders, nz, AoA
//   FUEL   tank groups, total / flow / endurance, CG
//   WPN    two bays with a rotary launcher each, door state, master arm, release mode, CCIP range
//   SYS    4 hydraulic systems + 4 generators / battery / APU (driven by the engine states)
// Small displays: DEP (digital entry panel, green text), COMM (radio / Link 16 text), POS (gear / bay / drag rudder
// position strip), ENG7 (orange segment engine readouts, centre stack), STBY1..3 (standby ASI / ADI / ALT faces).
import { MfdRenderer } from './mfd.js';

const K = { w: '#eef2f3', c: '#5fb8ff', g: '#56f07c', y: '#ffc634', r: '#ff3d33', m: '#ff52dc', dim: '#3f6fb8', faint: '#1a2a44', sky: '#2f6db0', gnd: '#8a5a24', a: '#ff9a2a' };
const D2R = Math.PI / 180, FT = 3.28084, LB = 2.2046;
const num = (v, def = 0) => (typeof v === 'number' && isFinite(v) ? v : def);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => ((a % 360) + 360) % 360;
const p3 = (v) => String(Math.round(wrap(v)) % 360).padStart(3, '0');
const grp = (v) => { const s = String(Math.round(Math.abs(v))); return (v < 0 ? '-' : '') + (s.length > 3 ? s.slice(0, -3) + ' ' + s.slice(-3) : s); };
const hhmm = (t) => { t = wrap(num(t) * 15) / 15; const H = Math.floor(t), M = Math.floor((t - H) * 60); return `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}`; };
const RANGES = [10, 20, 40, 80, 160];
export const B2_MFD_PAGES = ['EICAS', 'PFD', 'FCS', 'HSD', 'FUEL', 'WPN', 'SYS'];
// B-2 planform, right half (nose (0,-0.62), span 1.0 = half span): leading edge, then the double-W trailing edge
const WING = [[0, -0.62], [0.12, -0.5], [1.0, 0.29], [0.97, 0.36], [0.74, 0.18], [0.5, 0.39], [0.27, 0.18], [0.13, 0.31], [0, 0.2]];
const ELEV = [ // [poly, name] right side
  [[[0.13, 0.26], [0.27, 0.13], [0.27, 0.2], [0.13, 0.33]], 'I'],
  [[[0.5, 0.33], [0.72, 0.13], [0.74, 0.19], [0.5, 0.4]], 'M'],
  [[[0.76, 0.15], [0.9, 0.26], [0.88, 0.32], [0.74, 0.2]], 'O'],
];
const RUD = [[0.9, 0.26], [0.99, 0.3], [0.97, 0.36], [0.88, 0.32]];
const GLAS = [[-0.13, 0.27], [0.13, 0.27], [0.13, 0.33], [0, 0.29], [-0.13, 0.33]];
// key labels per side for the bezel keys (5 left / 5 right / 5 bottom); only some do something
const KEYS = {
  PFD: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  HSD: { L: ['RNG+', '#RNG', 'RNG-', '', 'DCLT'], B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  EICAS: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  FCS: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  FUEL: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  WPN: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  SYS: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
};
const SLOT = [0.18, 0.34, 0.5, 0.66, 0.82];

export class B2Mfd extends MfdRenderer {
  constructor(world) { super(world); this.rng = 2; this.dclt = false; }
  get range() { return RANGES[this.rng]; }

  // bezel key from the key index the cockpit computed: side 'L' | 'R' | 'B', i 0..4 -> action
  key(page, side, i) {
    const lab = KEYS[page]?.[side]?.[i];
    if (side === 'B') return i === 4 ? 'more' : 'page:' + ['EICAS', 'PFD', 'FCS', 'HSD'][i];
    if (lab === 'RNG+') { this.rng = Math.min(RANGES.length - 1, this.rng + 1); return 'range'; }
    if (lab === 'RNG-') { this.rng = Math.max(0, this.rng - 1); return 'range'; }
    if (lab === 'DCLT') { this.dclt = !this.dclt; return 'dclt'; }
    return null;
  }
  osbHit() { return 'next'; } // a click on the glass itself: next page

  draw(ctx, w, h, page, d) {
    this.c = ctx; this.w = w; this.h = h; this.u = Math.min(w, h) / 100; this._f = '';
    d = d || {};
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    try {
      const fn = this['b' + page];
      if (fn) fn.call(this, d); else this.t(String(page), w / 2, h / 2, 8, K.y);
      if (KEYS[page]) this.keys(page);
    } catch (e) {
      ctx.restore(); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); this._f = '';
      this.t('PAGE FAIL', w / 2, h / 2, 6, K.r);
      if (!this._warned) { this._warned = 1; console.warn('b2mfd', page, e); }
    }
    ctx.restore();
  }

  keys(page) {
    const { w, h, u } = this, k = KEYS[page];
    for (const side of ['L', 'R', 'B']) (k[side] || []).forEach((lab0, i) => {
      if (!lab0) return;
      const lab = lab0 === '#RNG' ? String(this.range) : lab0;
      if (side === 'B') this.t(lab, SLOT[i] * w, h - u * 2.6, 3.0, lab === page ? K.w : K.c);
      else this.t(lab, side === 'L' ? u * 1.5 : w - u * 1.5, SLOT[i] * h, 3.0, lab0 === '#RNG' ? K.g : K.c, side === 'L' ? 'left' : 'right');
    });
    this.ln(0, h - u * 5.6, w, h - u * 5.6, K.faint, 0.3);
  }
  wingPath(cx, cy, L) {
    const c = this.c; c.beginPath();
    WING.forEach(([x, y], i) => (i ? c.lineTo(cx + x * L, cy + y * L) : c.moveTo(cx + x * L, cy + y * L)));
    for (let i = WING.length - 1; i >= 0; i--) c.lineTo(cx - WING[i][0] * L, cy + WING[i][1] * L);
    c.closePath();
  }
  // ---------- PFD ----------
  bPFD(d) {
    const { c, w, h, u } = this, r = d.r || {}, b2 = d.b2 || {}, ap = b2.ap || {};
    const pitch = num(r.pitch), bank = num(r.bank), hdg = num(r.heading), spd = num(d.cas, num(r.ias)), alt = num(r.altitude), vsi = num(r.vsi);
    const ax0 = w * 0.22, ay0 = h * 0.13, aw = w * 0.56, ah = h * 0.6, cx = ax0 + aw / 2, cy = ay0 + ah * 0.5, ppd = ah / 46;
    this.attitude(ax0, ay0, aw, ah, cx, cy, pitch, bank, ppd, K.sky, K.gnd, aw);
    this.bankScale(cx, cy, ah * 0.42, bank);
    const fpm = cy + clamp(num(r.alpha), -10, 20) * ppd;
    c.strokeStyle = K.g; this.lw(0.4); c.beginPath(); c.arc(cx, fpm, u * 1.3, 0, Math.PI * 2);
    c.moveTo(cx - u * 1.3, fpm); c.lineTo(cx - u * 3.4, fpm); c.moveTo(cx + u * 1.3, fpm); c.lineTo(cx + u * 3.4, fpm); c.stroke();
    this.wings(cx, cy, u * 8);
    this.vtape(w * 0.04, ay0, w * 0.15, ah, spd, ah / 100, 10, 20, (v) => String(v), -1, 3.8, spd.toFixed(0));
    this.vtape(w * 0.81, ay0, w * 0.15, ah, alt, ah / 1000, 100, 500, (v) => String(v), 1, 3.6, grp(alt).replace(' ', ''));
    if (ap.on && ap.alt != null) { const y = clamp(cy - (ap.alt - alt) * ah / 1000, ay0, ay0 + ah); c.fillStyle = K.m; c.fillRect(w * 0.81, y - u * 0.8, u * 1.6, u * 1.6); }
    if (ap.at && ap.spd != null) { const y = clamp(cy - (ap.spd - spd) * ah / 100, ay0, ay0 + ah); c.fillStyle = K.m; c.fillRect(w * 0.19 - u * 1.6, y - u * 0.8, u * 1.6, u * 1.6); }
    this.htape(ax0, h * 0.77, aw, h * 0.055, hdg, aw / 60, 3.4);
    if (ap.on && ap.hdg != null) { const x = cx + clamp(((ap.hdg - hdg + 540) % 360) - 180, -30, 30) * aw / 60; c.fillStyle = K.m; c.fillRect(x - u * 0.8, h * 0.77 - u * 1.4, u * 1.6, u * 1.4); }
    // mode line (FMA): autopilot / autothrottle
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h * 0.095);
    const fm = [[ap.at ? 'SPD ' + Math.round(ap.spd) : 'THR MAN', ap.at ? K.g : K.w], [ap.on ? 'HDG ' + p3(ap.hdg) : 'ROLL', ap.on ? K.g : K.w], [ap.on ? 'ALT ' + grp(ap.alt) : 'PITCH', ap.on ? K.g : K.w], [ap.on ? 'AP' : 'AP OFF', ap.on ? K.g : K.dim]];
    fm.forEach(([s, col], i) => this.t(s, w * (0.13 + i * 0.25), h * 0.05, 3.5, col));
    for (let i = 1; i < 4; i++) this.ln(w * i * 0.25, h * 0.015, w * i * 0.25, h * 0.085, K.faint, 0.4);
    this.t(`M ${num(r.mach).toFixed(2)}`, w * 0.05, h * 0.85, 3.6, K.g, 'left');
    this.t(`G ${num(d.fcs && d.fcs.nzF, 1).toFixed(1)}`, w * 0.05, h * 0.895, 3.6, K.g, 'left');
    this.t(`${vsi >= 0 ? '+' : '-'}${grp(Math.abs(vsi))}`, w * 0.95, h * 0.85, 3.6, K.g, 'right');
    this.t('VS', w * 0.95, h * 0.895, 3.1, K.c, 'right');
    this.t(`AOA ${num(r.alpha).toFixed(1)}`, w * 0.5, h * 0.88, 3.3, K.g);
  }
  // ---------- HSD ----------
  bHSD(d) {
    const { c, w, h, u } = this, r = d.r || {}, own = d.own || {}, b2 = d.b2 || {}, tac = b2.tac || {};
    const hdg = num(r.heading, num(own.heading)), hr = hdg * D2R, ch = Math.cos(hr), sh = Math.sin(hr);
    const rng = this.range, cx = w * 0.5, cy = h * 0.52, R = h * 0.4, k = R / (rng * 1852);
    const ox = num(own.x), oz = num(own.z);
    const P = (x, z) => { const dx = x - ox, dz = z - oz; return [cx + (dx * ch + dz * sh) * k, cy + (-dx * sh + dz * ch) * k]; };
    c.save(); c.beginPath(); c.arc(cx, cy, R + u * 0.5, 0, Math.PI * 2); c.clip();
    const mw = this.world.mapWindow?.(ox, oz), map = !this.dclt && (mw?.canvas || this.mapImg()), bb = mw || this.world.bounds;
    if (map && bb) { c.save(); c.globalAlpha = 0.18; c.translate(cx, cy); c.rotate(-hr); c.scale(k, k); c.drawImage(map, bb.minX - ox, bb.minZ - oz, bb.maxX - bb.minX, bb.maxZ - bb.minZ); c.restore(); }
    c.strokeStyle = K.dim; this.lw(0.3); c.setLineDash([u, u * 1.4]); c.beginPath(); c.arc(cx, cy, R / 2, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    // flak rings + bases
    for (const f of tac.flak || []) {
      if (!f.alive) continue;
      const [px, py] = P(f.x, f.z), rr = num(f.range, 7500) * k;
      c.strokeStyle = 'rgba(255,70,50,0.55)'; this.lw(0.35); c.beginPath(); c.arc(px, py, rr, 0, Math.PI * 2); c.stroke();
    }
    for (const ap of this.world.airports || []) {
      const [px, py] = P(num(ap.x), num(ap.z));
      if (Math.hypot(px - cx, py - cy) > R) continue;
      c.strokeStyle = K.c; this.lw(0.3); c.beginPath(); c.arc(px, py, u * 1.6, 0, Math.PI * 2); c.stroke();
      if (!this.dclt) this.t(ap.id || '', px + u * 2.4, py + u * 2.2, 2.9, K.c, 'left');
    }
    let near = null;
    for (const b of tac.bases || []) {
      const [px, py] = P(b.x, b.z), dd = Math.hypot(b.x - ox, b.z - oz);
      if (b.alive && (!near || dd < near.dd)) near = { ...b, px, py, dd };
      c.save(); c.translate(px, py); c.rotate(Math.PI / 4);
      c.strokeStyle = b.alive ? K.r : K.dim; this.lw(0.5); c.strokeRect(-u * 1.6, -u * 1.6, u * 3.2, u * 3.2); c.restore();
      this.t(b.name || '', px + u * 2.6, py - u * 2.2, 3.0, b.alive ? K.r : K.dim, 'left');
    }
    if (near) { c.strokeStyle = K.m; this.lw(0.4); c.setLineDash([u * 1.5, u]); c.beginPath(); c.moveTo(cx, cy); c.lineTo(near.px, near.py); c.stroke(); c.setLineDash([]); }
    if (b2.ccip) { const [px, py] = P(b2.ccip[0], b2.ccip[2]); c.strokeStyle = K.y; this.lw(0.5); c.beginPath(); c.arc(px, py, u * 1.4, 0, Math.PI * 2); c.moveTo(px - u * 2.6, py); c.lineTo(px + u * 2.6, py); c.stroke(); }
    c.restore();
    // compass rose
    c.strokeStyle = K.w; this.lw(0.3); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2);
    for (let a = 0; a < 360; a += 5) {
      const q = (a - hdg) * D2R, l = a % 30 === 0 ? 2.4 : a % 10 === 0 ? 1.5 : 0.8;
      c.moveTo(cx + Math.sin(q) * R, cy - Math.cos(q) * R); c.lineTo(cx + Math.sin(q) * (R - l * u), cy - Math.cos(q) * (R - l * u));
    }
    c.stroke();
    for (let a = 0; a < 360; a += 30) {
      const q = (a - hdg) * D2R, rr = R - u * 4.6;
      if (Math.abs(((a - hdg + 540) % 360) - 180) < 8) continue;
      this.t(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : String(a / 10), cx + Math.sin(q) * rr, cy - Math.cos(q) * rr, 3.1, K.w);
    }
    // own-ship triangle
    c.fillStyle = K.w; c.beginPath(); c.moveTo(cx, cy - u * 2.4); c.lineTo(cx + u * 2.2, cy + u * 1.8); c.lineTo(cx - u * 2.2, cy + u * 1.8); c.closePath(); c.fill();
    this.tb(p3(hdg), cx, cy - R - u * 3.4, 3.8, K.w);
    this.lv('GS', grp(num(r.gs)), w * 0.06, h * 0.07);
    this.lv('ALT', grp(num(r.altitude)), w * 0.94, h * 0.07, 'right');
    if (near) { this.t(near.name, w * 0.94, h * 0.87, 3.0, K.m, 'right'); this.t(`${p3(Math.atan2(near.x - ox, -(near.z - oz)) / D2R)}/${(near.dd / 1852).toFixed(1)}`, w * 0.94, h * 0.905, 3.6, K.m, 'right'); }
  }
  // ---------- EICAS ----------
  bEICAS(d) {
    const { c, w, h, u } = this, e = d.eng || {}, es = e.e || [], b2 = d.b2 || {};
    const lev = b2.lever || [];
    this.t('N2 %', w * 0.5, h * 0.05, 3.0, K.c);
    for (let i = 0; i < 4; i++) {
      const x = w * (0.14 + i * 0.24), en = es[i] || {}, n2 = num(en.n2), run = en.state === 'run';
      this.gauge(x, h * 0.16, w * 0.085, n2, 0, 110, [[0, 100, K.g], [100, 110, K.r]], n2.toFixed(1), en.state === 'off' ? K.dim : null);
      this.t(String(i + 1), x, h * 0.07, 3.4, K.w);
      const egt = run || en.state === 'light' ? num(e.ftit) * (0.97 + i * 0.012) : 20 + n2 * 6;
      const rows = [['EGT', Math.round(egt), egt > 880 ? K.y : K.g], ['FF', run ? Math.round(num(e.fuelFlow) * 3600 * LB / 4 / 10) * 10 : 0, K.g], ['OIL', Math.round(num(e.oil) * (run ? 1 : 0.2)), K.g], ['THR', Math.round(num(en.thrust) / 4448), K.g]];
      rows.forEach(([lab, v, col], j) => { this.t(lab, x - w * 0.09, h * (0.3 + j * 0.055), 2.8, K.c, 'left'); this.t(String(v), x + w * 0.09, h * (0.3 + j * 0.055), 3.5, col, 'right'); });
      // lever position bar
      const bx = x - u * 1.2, by0 = h * 0.53, bh = h * 0.12, lv = clamp(num(lev[i], num(d.throttle)), 0, 1);
      c.strokeStyle = K.dim; this.lw(0.3); c.strokeRect(bx, by0, u * 2.4, bh);
      c.fillStyle = K.c; c.fillRect(bx, by0 + bh * (1 - lv), u * 2.4, bh * lv);
      this.t(en.state === 'run' ? 'RUN' : en.state === 'off' ? 'OFF' : en.state === 'crank' ? 'CRNK' : 'LITE', x, h * 0.685, 3.0, run ? K.g : en.state === 'off' ? K.dim : K.y);
    }
    this.t('LEVER', w * 0.02, h * 0.59, 2.6, K.c, 'left');
    this.ln(w * 0.02, h * 0.72, w * 0.98, h * 0.72, K.faint, 0.4);
    // alerts
    const warn = (d.warn || []).filter((x) => typeof x === 'string');
    const RED = /PULL UP|FIRE|ENGINE|OVERSPEED|STALL/;
    const st = [];
    if (num(d.gear) > 0.99) st.push('GEAR DN'); if (num(d.bayPos) > 0.05) st.push('BAY OPEN'); if (num(d.sb) > 0.1) st.push('DRAG RUD'); if (d.parking) st.push('PARK BRK');
    if (e.apu && e.apu !== 'off') st.push('APU ' + (e.apu === 'on' ? 'ON' : 'START')); if ((b2.ap || {}).on) st.push('AP ENGD');
    let y = h * 0.76;
    for (const m of warn.slice(0, 4)) { this.t(m, w * 0.05, y, 3.4, RED.test(m) ? K.r : K.y, 'left'); y += h * 0.045; }
    st.slice(0, 5).forEach((s, i) => this.t(s, w * 0.95, h * 0.76 + i * h * 0.04, 3.0, K.w, 'right'));
    this.t(`FUEL ${grp(num(e.fuel) * LB)} LB`, w * 0.05, h * 0.915, 3.2, K.g, 'left');
  }
  // ---------- FCS ----------
  bFCS(d) {
    const { c, w, h, u } = this, s = d.surf || {}, f = d.fcs || {};
    const cx = w * 0.5, cy = h * 0.42, L = w * 0.43;
    this.wingPath(cx, cy, L); c.strokeStyle = K.w; this.lw(0.35); c.stroke();
    const el = num(s.elevator), ai = num(s.aileron), yaw = num(s.rudder), sb = num(d.sb);
    const def = { I: [el * 22 - ai * 10, el * 22 + ai * 10], M: [el * 22 - ai * 20, el * 22 + ai * 20], O: [el * 22 - ai * 25, el * 22 + ai * 25] };
    for (const [poly, n] of ELEV) for (const sd of [1, -1]) {
      const deg = def[n][sd > 0 ? 0 : 1];
      this.poly(poly, cx, cy, L, sd); c.fillStyle = Math.abs(deg) > 2 ? 'rgba(86,240,124,0.55)' : 'rgba(86,240,124,0.18)'; c.fill(); c.strokeStyle = K.g; this.lw(0.3); c.stroke();
      const [px, py] = poly[2]; this.t(`${deg >= 0 ? 'U' : 'D'}${Math.abs(deg).toFixed(0)}`, cx + px * L * sd, cy + py * L + u * 3.4, 2.7, K.g);
    }
    for (const sd of [1, -1]) {
      const open = clamp(sb * 45 + Math.max(0, sd * yaw) * 45, 0, 60);
      this.poly(RUD, cx, cy, L, sd); c.fillStyle = open > 2 ? 'rgba(255,198,52,0.6)' : 'rgba(86,240,124,0.15)'; c.fill(); c.strokeStyle = open > 2 ? K.y : K.g; c.stroke();
      this.t(`${open.toFixed(0)}°`, cx + sd * 0.95 * L, cy + 0.44 * L, 2.8, open > 2 ? K.y : K.g);
    }
    this.poly(GLAS, cx, cy, L); c.fillStyle = 'rgba(86,240,124,0.25)'; c.fill(); c.strokeStyle = K.g; c.stroke();
    this.t('GLAS', cx, cy + 0.38 * L, 2.6, K.c);
    this.t('DRAG RUDDERS', cx, cy + 0.5 * L, 2.8, K.c);
    const rows = [['NZ', num(f.nzF, 1).toFixed(2)], ['AOA', num(f.alpha).toFixed(1)], ['BETA', num(f.beta).toFixed(1)], ['MODE', String(f.mode || 'UA').toUpperCase()]];
    rows.forEach(([a, b], i) => { this.t(a, w * (0.08 + i * 0.23), h * 0.7, 3.0, K.c, 'left'); this.t(b, w * (0.08 + i * 0.23), h * 0.75, 3.8, K.g, 'left'); });
    this.t('FLCS QUAD  A B C D', w * 0.08, h * 0.83, 3.0, K.w, 'left');
    ['A', 'B', 'C', 'D'].forEach((q, i) => this.check(w * (0.56 + i * 0.075), h * 0.865, u * 2, K.g));
  }
  // ---------- FUEL ----------
  bFUEL(d) {
    const { c, w, h, u } = this, e = d.eng || {};
    const fuel = num(e.fuel), MAX = 75750, frac = clamp(fuel / MAX, 0, 1);
    const cx = w * 0.5, cy = h * 0.36, L = w * 0.43;
    this.wingPath(cx, cy, L); c.strokeStyle = K.dim; this.lw(0.3); c.stroke();
    const tanks = [[[0.14, -0.38], [0.42, -0.12], [0.42, 0.12], [0.16, 0.12]], [[0.46, -0.08], [0.78, 0.18], [0.66, 0.2], [0.46, 0.2]]];
    const shares = [0.6, 0.4];
    tanks.forEach((p, i) => {
      const f = clamp(frac * (i ? 0.92 : 1.08), 0, 1);
      for (const sd of [1, -1]) {
        this.poly(p, cx, cy, L, sd); c.fillStyle = `rgba(86,240,124,${0.12 + 0.45 * f})`; c.fill(); c.strokeStyle = K.g; this.lw(0.3); c.stroke();
        const mx = p.reduce((a, q) => a + q[0], 0) / 4, my = p.reduce((a, q) => a + q[1], 0) / 4;
        this.t((fuel * shares[i] / 2 * LB / 1000).toFixed(1) + 'K',cx + mx * L * sd, cy + my * L, 3.0, K.w);
      }
    });
    const ff = num(e.fuelFlow) * 3600 * LB, endur = ff > 1 ? fuel * LB / ff : 0;
    const rows = [['TOTAL', grp(fuel * LB) + ' LB'], ['FLOW', grp(ff) + ' PPH'], ['ENDUR', endur ? `${Math.floor(endur)}:${String(Math.floor((endur % 1) * 60)).padStart(2, '0')}` : '--:--'], ['GW', grp(num(d.gw) * LB) + ' LB'], ['CG', (31.5 + (1 - frac) * 1.2).toFixed(1) + ' %MAC']];
    rows.forEach(([a, b], i) => { this.t(a, w * 0.12, h * (0.62 + i * 0.055), 3.2, K.c, 'left'); this.t(b, w * 0.88, h * (0.62 + i * 0.055), 3.8, K.g, 'right'); });
  }
  // ---------- WPN ----------
  bWPN(d) {
    const { c, w, h, u } = this, b2 = d.b2 || {};
    const n = Math.max(0, Math.round(num(b2.bombs))), max = num(b2.bombMax, 24), per = Math.ceil(max / 2);
    const bp = clamp(num(d.bayPos), 0, 1), door = bp < 0.03 ? 'CLSD' : bp > 0.97 ? 'OPEN' : 'TRAN';
    for (const sd of [-1, 1]) {
      const bx = w * (0.5 + sd * 0.22), by = h * 0.32, R = w * 0.13;
      const left = sd < 0 ? Math.ceil(n / 2) : Math.floor(n / 2);
      c.strokeStyle = bp > 0.03 ? K.y : K.w; this.lw(0.4); c.strokeRect(bx - R * 1.25, by - R * 1.25, R * 2.5, R * 2.5);
      c.strokeStyle = K.dim; c.beginPath(); c.arc(bx, by, R * 0.25, 0, Math.PI * 2); c.stroke();
      for (let i = 0; i < per; i++) {
        const q = i / per * Math.PI * 2 - Math.PI / 2, px = bx + Math.cos(q) * R * 0.85, py = by + Math.sin(q) * R * 0.85;
        c.beginPath(); c.arc(px, py, R * 0.16, 0, Math.PI * 2);
        if (i < left) { c.fillStyle = K.g; c.fill(); } else { c.strokeStyle = K.dim; this.lw(0.3); c.stroke(); }
      }
      this.t(sd < 0 ? 'L BAY RL' : 'R BAY RL', bx, by + R * 1.55, 3.0, K.c);
      this.t(door, bx, by + R * 1.95, 3.6, bp < 0.03 ? K.g : K.y);
    }
    const rows = [['STORE', 'GB-500'], ['QTY', `${n}/${max}`], ['MODE', 'CCIP'], ['RELEASE', b2.armed ? (bp > 0.85 ? 'READY' : 'BAY CLSD') : 'SAFE'], ['IMPACT', b2.ccipRange ? (b2.ccipRange / 1852).toFixed(1) + ' NM' : '---']];
    rows.forEach(([a, b], i) => { this.t(a, w * 0.12, h * (0.6 + i * 0.05), 3.1, K.c, 'left'); this.t(b, w * 0.88, h * (0.6 + i * 0.05), 3.7, b === 'SAFE' || b === 'BAY CLSD' ? K.y : K.g, 'right'); });
    this.tb(b2.armed ? 'MASTER ARM' : 'ARM SAFE', w * 0.5, h * 0.88, 3.6, b2.armed ? K.y : K.w);
  }
  // ---------- SYS ----------
  bSYS(d) {
    const { c, w, h, u } = this, e = d.eng || {}, es = e.e || [];
    this.t('HYDRAULICS', w * 0.5, h * 0.06, 3.2, K.c);
    for (let i = 0; i < 4; i++) {
      const x = w * (0.16 + i * 0.227), on = es[i]?.state === 'run', p = on ? 4000 : Math.round(num(es[i]?.n2) * 30);
      c.strokeStyle = on ? K.g : K.dim; this.lw(0.4); c.strokeRect(x - w * 0.08, h * 0.1, w * 0.16, h * 0.17);
      this.t(`SYS ${i + 1}`, x, h * 0.13, 2.9, K.w); this.t(String(p), x, h * 0.19, 3.8, on ? K.g : K.y); this.t('PSI', x, h * 0.24, 2.6, K.c);
    }
    this.t('ELECTRICAL', w * 0.5, h * 0.34, 3.2, K.c);
    for (let i = 0; i < 4; i++) {
      const x = w * (0.16 + i * 0.227), on = es[i]?.state === 'run' && num(es[i]?.n2) > 60;
      c.strokeStyle = on ? K.g : K.dim; this.lw(0.4); c.beginPath(); c.arc(x, h * 0.44, w * 0.06, 0, Math.PI * 2); c.stroke();
      this.t(`GEN ${i + 1}`, x, h * 0.42, 2.8, K.w); this.t(on ? '115V' : 'OFF', x, h * 0.465, 3.0, on ? K.g : K.y);
      this.ln(x, h * 0.44 + w * 0.06, x, h * 0.6, on ? K.g : K.dim, 0.4);
    }
    const bus = es.some((x) => x.state === 'run' && x.n2 > 60);
    this.ln(w * 0.1, h * 0.6, w * 0.9, h * 0.6, bus ? K.g : e.battery ? K.y : K.dim, 0.8);
    this.t('AC BUS', w * 0.5, h * 0.63, 2.8, K.c);
    const items = [['BATT', e.battery ? 'ON' : 'OFF', e.battery], ['APU', String(e.apu || 'off').toUpperCase(), e.apu === 'on'], ['APU GEN', e.apu === 'on' ? '115V' : 'OFF', e.apu === 'on'], ['OXY', '5L 92%', true], ['CABIN', '8000 FT', true]];
    items.forEach(([a, b, ok], i) => { this.t(a, w * 0.12, h * (0.7 + i * 0.045), 3.0, K.c, 'left'); this.t(b, w * 0.88, h * (0.7 + i * 0.045), 3.5, ok ? K.g : K.y, 'right'); });
  }
  // ---------- DEP (digital entry panel screen: green text) ----------
  bDEP(d) {
    const { w, h } = this, r = d.r || {}, b2 = d.b2 || {}, ap = b2.ap || {}, G = '#5dff6e';
    const lines = [
      ['DEP  ' + (b2.depPage || 'NAV'), G], [`HDG ${p3(num(r.heading))}  GS ${Math.round(num(r.gs))}`, G], [`ALT ${grp(num(r.altitude))}`, G],
      [`AP ${ap.on ? 'ON ' : 'OFF'} A/T ${ap.at ? 'ON' : 'OFF'}`, ap.on ? G : '#2f9a3c'], [`SEL ${ap.alt != null ? grp(ap.alt) : '-----'} / ${ap.hdg != null ? p3(ap.hdg) : '---'}`, G],
      ['> ' + (b2.depBuf ?? ''), '#c8ffc8'],
    ];
    lines.forEach(([s, col], i) => this.t(s, w * 0.04, h * (0.1 + i * 0.16), 10.5, col, 'left'));
  }
  // ---------- COMM (radio / Link 16 text display) ----------
  bCOMM(d) {
    const { w, h } = this, G = '#5dff6e';
    const rows = ['COMM1 UHF 251.300', 'COMM2 UHF 311.000', 'HF   11.175 USB', 'HQ   WOD 07  NET A', 'L16  ANT DPLOYD', 'SATCOM  RX', `TIME ${hhmm(d.time)}Z`];
    rows.forEach((s, i) => this.t(s, w * 0.05, h * (0.08 + i * 0.13), 8.5, i === 4 ? '#ffd23a' : G, 'left'));
  }
  // ---------- POS (gear / bay / drag rudder position strip, centre stack) ----------
  bPOS(d) {
    const { c, w, h } = this, Y = '#ffcc33';
    const cols = [['GEAR', num(d.gear)], ['BAY', num(d.bayPos)], ['RUD', num(d.sb)]];
    cols.forEach(([lab, v], i) => {
      const x = w * (0.18 + i * 0.32), y0 = h * 0.12, bh = h * 0.72, bw = w * 0.2;
      c.strokeStyle = '#7a6420'; c.lineWidth = 2; c.strokeRect(x - bw / 2, y0, bw, bh);
      c.fillStyle = Y; c.fillRect(x - bw / 2 + 3, y0 + bh * (1 - clamp(v, 0, 1)) + 3, bw - 6, bh * clamp(v, 0, 1) - 6 > 0 ? bh * clamp(v, 0, 1) - 6 : 0);
      this.t(lab, x, h * 0.93, 7.5, Y);
    });
  }
  // ---------- ENG7: orange segment readouts (N2 / EGT x4) ----------
  bENG7(d) {
    const { c, w, h } = this, e = d.eng || {}, es = e.e || [], O = '#ff8a1e';
    c.fillStyle = '#120600'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      const x = w * (0.13 + i * 0.245), en = es[i] || {}, run = en.state === 'run' || en.state === 'light';
      const egt = run ? num(e.ftit) * (0.97 + i * 0.012) : 20 + num(en.n2) * 6;
      c.fillStyle = 'rgba(255,138,30,0.08)'; c.fillRect(x - w * 0.1, h * 0.08, w * 0.2, h * 0.36); c.fillRect(x - w * 0.1, h * 0.54, w * 0.2, h * 0.36);
      this.t(num(en.n2).toFixed(0).padStart(3, ' '), x, h * 0.27, 26, O);
      this.t(String(Math.round(egt)).padStart(3, ' '), x, h * 0.73, 26, O);
    }
  }
  // ---------- standby instruments (round faces) ----------
  bSTBY1(d) { // airspeed
    const { c, w, h, u } = this, cx = w / 2, cy = h / 2, R = w * 0.46, v = num(d.cas, num(d.r && d.r.ias));
    this.face(cx, cy, R); c.strokeStyle = K.w;
    for (let s = 0; s <= 500; s += 10) { const q = (-90 + s / 500 * 330) * D2R, l = s % 50 ? 0.08 : 0.16; this.lw(s % 50 ? 0.4 : 0.8); c.beginPath(); c.moveTo(cx + Math.cos(q) * R * 0.95, cy + Math.sin(q) * R * 0.95); c.lineTo(cx + Math.cos(q) * R * (0.95 - l), cy + Math.sin(q) * R * (0.95 - l)); c.stroke(); if (s % 100 === 0) this.t(String(s / 10), cx + Math.cos(q) * R * 0.66, cy + Math.sin(q) * R * 0.66, 9, K.w); }
    this.needle(cx, cy, R * 0.85, (-90 + clamp(v, 0, 500) / 500 * 330) * D2R); this.t('KNOTS', cx, cy + R * 0.38, 6.5, K.w);
  }
  bSTBY2(d) { // attitude
    const { c, w, h } = this, r = d.r || {}, cx = w / 2, cy = h / 2, R = w * 0.46;
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.clip();
    this.attitude(0, 0, w, h, cx, cy, num(r.pitch), num(r.bank), h / 70, '#3d77b0', '#6b4524', w * 1.2, 7);
    c.restore();
    this.bankScale(cx, cy, R * 0.8, num(r.bank), 2.2); this.wings(cx, cy, w * 0.12);
    c.strokeStyle = '#222'; c.lineWidth = w * 0.03; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
  }
  bSTBY3(d) { // altimeter
    const { c, w, h } = this, cx = w / 2, cy = h / 2, R = w * 0.46, alt = num(d.r && d.r.altitude);
    this.face(cx, cy, R); c.strokeStyle = K.w;
    for (let i = 0; i < 50; i++) { const q = (-90 + i * 7.2) * D2R, l = i % 5 ? 0.08 : 0.16; this.lw(i % 5 ? 0.4 : 0.8); c.beginPath(); c.moveTo(cx + Math.cos(q) * R * 0.95, cy + Math.sin(q) * R * 0.95); c.lineTo(cx + Math.cos(q) * R * (0.95 - l), cy + Math.sin(q) * R * (0.95 - l)); c.stroke(); if (i % 5 === 0) this.t(String(i / 5), cx + Math.cos(q) * R * 0.68, cy + Math.sin(q) * R * 0.68, 11, K.w); }
    c.fillStyle = '#000'; c.fillRect(cx - w * 0.2, cy + R * 0.22, w * 0.4, h * 0.13); c.strokeStyle = '#666'; c.lineWidth = 2; c.strokeRect(cx - w * 0.2, cy + R * 0.22, w * 0.4, h * 0.13);
    this.t(String(Math.round(alt / 10) * 10).padStart(5, '0'), cx, cy + R * 0.22 + h * 0.068, 9, K.w);
    this.needle(cx, cy, R * 0.86, (-90 + (alt % 1000) / 1000 * 360) * D2R);
  }
  face(cx, cy, R) { const c = this.c; c.fillStyle = '#0b0b0b'; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill(); }
  needle(cx, cy, L, q) { const c = this.c; c.strokeStyle = K.w; c.lineWidth = this.w * 0.025; c.beginPath(); c.moveTo(cx - Math.cos(q) * L * 0.15, cy - Math.sin(q) * L * 0.15); c.lineTo(cx + Math.cos(q) * L, cy + Math.sin(q) * L); c.stroke(); c.fillStyle = '#333'; c.beginPath(); c.arc(cx, cy, this.w * 0.04, 0, Math.PI * 2); c.fill(); }
}
