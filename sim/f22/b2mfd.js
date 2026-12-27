// B-2A display pages (2-D canvas), same interface as mfd.js (draw / osbHit) and built on its primitives.
// Per crew member the real panel has four 6" colour MFDs in a T (docs/B2_COCKPIT.md): EICAS | PFD | FCS on top, HSD
// below. Pages here:
//   PFD    EADI: attitude, bank scale, CAS / ALT tapes, heading tape, autopilot mode line
//   HSD    horizontal situation: triangle own-ship, compass rose, airports, enemy bases + flak rings, steering line,
//          CCIP impact point when the bays are open
//   EICAS  4x F118: N2 dials, boxes with EGT / FF / oil / thrust, fuel, alert list (warning / caution / status)
//   ENG    the same engines as four tall bars (N2 over the idle range), EGT and lever position
//   FCS    flying wing planform with the 3 elevons per side, GLAS (beaver tail) and the split drag rudders, nz, AoA
//   FUEL   tank groups, total / flow / endurance, CG
//   WPN    two bays with a rotary launcher each, door state, master arm, release mode, CCIP range
//   SYS    4 hydraulic systems + 4 generators / battery / APU (driven by the engine states)
// Small displays: DEP (digital entry panel, green text), COMM (radio / Link 16 text), POS (gear / bay / drag rudder
// position strip), ENG7 (orange segment engine readouts, centre stack), STBY1..3 (standby ASI / ADI / ALT faces).
import { MfdRenderer } from './mfd.js';

const K = { w: '#eef2f3', c: '#5fb8ff', g: '#56f07c', y: '#ffc634', r: '#ff3d33', m: '#ff52dc', dim: '#3f6fb8', faint: '#1a2a44', sky: '#3a8ae0', gnd: '#a8622a', a: '#ff9a2a', b: '#2f6fe8' };
const D2R = Math.PI / 180, FT = 3.28084, LB = 2.2046;
const num = (v, def = 0) => (typeof v === 'number' && isFinite(v) ? v : def);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => ((a % 360) + 360) % 360;
const p3 = (v) => String(Math.round(wrap(v)) % 360).padStart(3, '0');
const grp = (v) => { const s = String(Math.round(Math.abs(v))); return (v < 0 ? '-' : '') + (s.length > 3 ? s.slice(0, -3) + ' ' + s.slice(-3) : s); };
const hhmm = (t) => { t = wrap(num(t) * 15) / 15; const H = Math.floor(t), M = Math.floor((t - H) * 60); return `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}`; };
const RANGES = [10, 20, 40, 80, 160];
export const B2_MFD_PAGES = ['EICAS', 'ENG', 'PFD', 'FCS', 'HSD', 'FUEL', 'WPN', 'SYS'];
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
  HSD: { L: ['', 'RNG+', '#RNG', 'RNG-', ''], R: ['', '', 'DCLT', '', ''], B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  EICAS: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  ENG: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  FCS: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  FUEL: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  WPN: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
  SYS: { B: ['EICAS', 'PFD', 'FCS', 'HSD', 'MORE'] },
};
const SLOT = [0.18, 0.34, 0.5, 0.66, 0.82], TOP = ['ENG', 'FUEL', 'WPN', 'SYS', ''];

const ctxBox = (m, x, y, s) => { const c = m.c, b = (s.length * 2.1 + 2) * m.u; c.fillStyle = '#17346a'; c.fillRect(x - b / 2, y - m.u * 2.3, b, m.u * 4.4); };

export class B2Mfd extends MfdRenderer {
  constructor(world, o = {}) { super(world); this.rng = 2; this.dclt = false; this.slots = o.slots || SLOT; this.top = !!o.top; }
  get range() { return RANGES[this.rng]; }

  // bezel key from the key index the cockpit computed: side 'L' | 'R' | 'B', i 0..4 -> action
  // what stands beside a key (top row: only where the bezel has keys there)
  label(page, side, i) { const l = side === 'T' ? (this.top ? TOP[i] : '') : KEYS[page]?.[side]?.[i]; return l === '#RNG' ? '' : l || ''; }
  key(page, side, i) {
    const lab = KEYS[page]?.[side]?.[i];
    if (side === 'T') return this.top && TOP[i] ? 'page:' + TOP[i] : null;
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
      const off = this.top && KEYS[page] ? this.u * 5.6 : 0; ctx.translate(0, off); this.h = h - off;
      if (fn) fn.call(this, d); else this.t(String(page), w / 2, h / 2, 8, K.y);
      ctx.translate(0, -off); this.h = h; if (KEYS[page]) this.keys(page);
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
      if (side === 'B') { if (lab === page) { ctxBox(this, this.slots[i] * w, h - u * 2.6, lab); } this.t(lab, this.slots[i] * w, h - u * 2.6, 3.5, lab === page ? K.w : K.c); }
      else this.t(lab, side === 'L' ? u * 1.5 : w - u * 1.5, this.slots[i] * h, 3.5, lab0 === '#RNG' ? K.g : K.c, side === 'L' ? 'left' : 'right');
    });
    this.ln(0, h - u * 5.6, w, h - u * 5.6, K.faint, 0.3);
    if (this.top) { TOP.forEach((lab, i) => { if (!lab) return; if (lab === page) ctxBox(this, this.slots[i] * w, u * 2.8, lab); this.t(lab, this.slots[i] * w, u * 2.8, 3.5, lab === page ? K.w : K.c); }); this.ln(0, u * 5.4, w, u * 5.4, K.faint, 0.3); }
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
    const ax0 = w * 0.215, ay0 = h * 0.115, aw = w * 0.57, ah = h * 0.6, cx = ax0 + aw / 2, cy = ay0 + ah * 0.5, ppd = ah / 46;
    this.attitude(ax0, ay0, aw, ah, cx, cy, pitch, bank, ppd, K.sky, K.gnd, aw, 3.8);
    this.bankScale(cx, cy, ah * 0.42, bank, 1.25);
    const fpm = cy + clamp(num(r.alpha), -10, 20) * ppd;
    c.strokeStyle = K.g; this.lw(0.6); c.beginPath(); c.arc(cx, fpm, u * 1.5, 0, Math.PI * 2);
    c.moveTo(cx - u * 1.5, fpm); c.lineTo(cx - u * 4, fpm); c.moveTo(cx + u * 1.5, fpm); c.lineTo(cx + u * 4, fpm); c.stroke();
    this.wings(cx, cy, u * 9.5);
    const tw = w * 0.185; this.vtape(w * 0.015, ay0, tw, ah, spd, ah / 100, 10, 20, (v) => String(v), -1, 5, spd.toFixed(0));
    this.vtape(w * 0.8, ay0, tw, ah, alt, ah / 1000, 100, 500, (v) => String(v), 1, 4.6, grp(alt).replace(' ', ''));
    if (ap.on && ap.alt != null) { const y = clamp(cy - (ap.alt - alt) * ah / 1000, ay0, ay0 + ah); c.fillStyle = K.m; c.fillRect(w * 0.8, y - u, u * 1.8, u * 2); }
    if (ap.at && ap.spd != null) { const y = clamp(cy - (ap.spd - spd) * ah / 100, ay0, ay0 + ah); c.fillStyle = K.m; c.fillRect(w * 0.2 - u * 1.8, y - u, u * 1.8, u * 2); }
    this.htape(ax0 + aw * 0.06, h * 0.755, aw * 0.88, h * 0.07, hdg, aw / 60, 4.4);
    if (ap.on && ap.hdg != null) { const x = cx + clamp(((ap.hdg - hdg + 540) % 360) - 180, -26, 26) * aw / 60; c.fillStyle = K.m; c.fillRect(x - u, h * 0.755 - u * 1.7, u * 2, u * 1.7); }
    // mode line: autothrottle, roll, pitch, autopilot
    const fm = [[ap.at ? 'SPD ' + Math.round(ap.spd) : 'MAN THR', ap.at], [ap.on ? 'HDG ' + p3(ap.hdg) : 'ROLL', ap.on], [ap.on ? 'ALT ' + grp(ap.alt).replace(' ', '') : 'PITCH', ap.on], [ap.on ? 'A/P' : 'A/P OFF', ap.on]];
    fm.forEach(([s, k], i) => { if (k) { c.fillStyle = 'rgba(86,240,124,0.14)'; c.fillRect(w * i * 0.25 + u * 0.8, h * 0.012, w * 0.25 - u * 1.6, h * 0.078); } this.t(s, w * (0.125 + i * 0.25), h * 0.052, 4.1, k ? K.g : i === 3 ? K.dim : K.w); });
    for (let i = 1; i < 4; i++) this.ln(w * i * 0.25, h * 0.012, w * i * 0.25, h * 0.09, K.faint, 0.4);
    const v = (lab, val, x, y, al) => { this.t(lab, x, y, 3.6, K.c, al); this.t(val, al === 'right' ? x - u * 9 : x + u * 9, y, 4.6, K.g, al); };
    v('M', num(r.mach).toFixed(2), w * 0.03, h * 0.79, 'left'); v('G', num(d.fcs && d.fcs.nzF, 1).toFixed(1), w * 0.03, h * 0.865, 'left');
    v('V/S', `${vsi >= 0 ? '+' : '-'}${grp(Math.abs(Math.round(vsi / 10) * 10)).replace(' ', '')}`, w * 0.97, h * 0.79, 'right'); v('RA', d.agl < 5000 ? String(Math.round(d.agl)) : '----', w * 0.97, h * 0.865, 'right');
    this.t(spd < 40 ? 'AOA --' : `AOA ${num(r.alpha).toFixed(1)}`, w * 0.5, h * 0.872, 4.2, K.g);
  }
  // ---------- HSD ----------
  bHSD(d) {
    const { c, w, h, u } = this, r = d.r || {}, own = d.own || {}, b2 = d.b2 || {}, tac = b2.tac || {};
    const hdg = num(r.heading, num(own.heading)), hr = hdg * D2R, ch = Math.cos(hr), sh = Math.sin(hr);
    const rng = this.range, cx = w * 0.5, cy = h * 0.475, R = h * 0.385, k = R / (rng * 1852);
    const ox = num(own.x), oz = num(own.z);
    const P = (x, z) => { const dx = x - ox, dz = z - oz; return [cx + (dx * ch + dz * sh) * k, cy + (-dx * sh + dz * ch) * k]; };
    c.save(); c.beginPath(); c.arc(cx, cy, R + u * 0.5, 0, Math.PI * 2); c.clip();
    const mw = this.world.mapWindow?.(ox, oz), map = !this.dclt && (this.world.mapWindow ? mw?.canvas : this.mapImg()), bb = mw || this.world.bounds;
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
      if (!this.dclt) this.t(ap.id || '', px + u * 2.4, py + u * 2.2, 3.4, K.c, 'left');
    }
    let near = null;
    for (const b of tac.bases || []) {
      const [px, py] = P(b.x, b.z), dd = Math.hypot(b.x - ox, b.z - oz);
      if (b.alive && (!near || dd < near.dd)) near = { ...b, px, py, dd };
      c.save(); c.translate(px, py); c.rotate(Math.PI / 4);
      c.strokeStyle = b.alive ? K.r : K.dim; this.lw(0.5); c.strokeRect(-u * 1.6, -u * 1.6, u * 3.2, u * 3.2); c.restore();
      this.t(b.name || '', px + u * 2.6, py - u * 2.2, 3.6, b.alive ? K.r : K.dim, 'left');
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
      const q = (a - hdg) * D2R, rr = R - u * 5;
      if (Math.abs(((a - hdg + 540) % 360) - 180) < 8) continue;
      this.t(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : String(a / 10), cx + Math.sin(q) * rr, cy - Math.cos(q) * rr, 4.2, K.w);
    }
    // own-ship triangle
    c.fillStyle = K.w; c.beginPath(); c.moveTo(cx, cy - u * 2.4); c.lineTo(cx + u * 2.2, cy + u * 1.8); c.lineTo(cx - u * 2.2, cy + u * 1.8); c.closePath(); c.fill();
    this.tb(p3(hdg), cx, cy - R - u * 3.6, 5, K.w, 'center', '#000');
    const blk = (x, y, al, L) => L.forEach(([a, b, col], i) => { this.t(a, x, y + i * u * 5.4, 3.7, K.c, al); this.t(b, al === 'left' ? x + u * 8.6 : x - u * 8.6, y + i * u * 5.4, 4.5, col || K.g, al); });
    const dir = near ? Math.atan2(near.x - ox, -(near.z - oz)) / D2R : 0, nm = near ? near.dd / 1852 : 0, gs = num(r.gs), ete = near && gs > 60 ? (nm / gs) * 60 : null;
    blk(w * 0.03, h * 0.045, 'left', [['GS', grp(gs)], ['TAS', grp(num(r.tas) * (num(r.tas) < 420 && num(r.mach) > 0.5 ? 1.94384 : 1))]]); blk(w * 0.97, h * 0.045, 'right', [['ALT', grp(num(r.altitude)).replace(' ', '')], ['WND', d.wind || '---']]);
    blk(w * 0.03, h * 0.8, 'left', near ? [['WPT', near.name, K.m], ['BRG', p3(dir), K.m]] : [['WPT', '---']]); blk(w * 0.97, h * 0.8, 'right', near ? [['NM', nm.toFixed(1), K.m], ['ETE', ete != null ? `${Math.floor(ete)}:${String(Math.floor((ete % 1) * 60)).padStart(2, '0')}` : '--:--', K.m]] : [['TIME', hhmm(d.time)]]);
  }
  // ---------- EICAS: white dials over boxes, the names of the rows in the middle ----------
  _eng(d, i) { const e = d.eng || {}, en = (e.e || [])[i] || {}, run = en.state === 'run', n2 = num(en.n2), lv = clamp(num((d.b2?.lever || [])[i], num(d.throttle)), 0, 1); return { run, st: en.state || 'off', n2, egt: run || en.state === 'light' ? num(e.ftit) * (0.97 + i * 0.012) : 20 + n2 * 6, ff: run ? Math.round(num(e.fuelFlow) * 3600 * LB / 4 / 10) * 10 : 0, oil: Math.round(num(e.oil) * (run ? 1 : 0.2)), thr: Math.round(num(en.thrust) / 4448), lv }; }
  _alerts(d) {
    const e = d.eng || {}, warn = (d.warn || []).filter((x) => typeof x === 'string'), st = []; if (num(d.gear) > 0.99) st.push('GEAR DOWN'); if (num(d.bayPos) > 0.05) st.push('BAY OPEN'); if (num(d.sb) > 0.1) st.push('DRAG RUD'); if (d.parking) st.push('PARK BRK'); if (e.apu && e.apu !== 'off') st.push('APU ' + (e.apu === 'on' ? 'ON' : 'START')); if (d.b2?.ap?.on) st.push('A/P ON'); if (d.b2?.ap?.at) st.push('A/T ON');
    return { warn, st, red: (x) => /PULL UP|FIRE|ENGINE|OVERSPEED|STALL/.test(x) };
  }
  bEICAS(d) {
    const { c, w, h, u } = this, X = [0.12, 0.345, 0.655, 0.88], A = (v) => (150 + (clamp(v, 0, 110) / 110) * 240) * D2R, r = w * 0.092, y0 = h * 0.125;
    this.t('RPM', w * 0.5, y0 + r * 0.1, 3.9, K.c); [['EGT', '°C'], ['FF', 'PPH'], ['OIL', 'PSI'], ['THR', 'KLB']].forEach(([a, b], j) => { this.t(a, w * 0.5, h * (0.335 + j * 0.082), 3.9, K.c); void b; });
    for (let i = 0; i < 4; i++) {
      const x = w * X[i], E = this._eng(d, i), col = E.st === 'off' ? K.dim : E.run ? K.w : K.y;
      c.strokeStyle = col; this.lw(0.9); c.beginPath(); c.arc(x, y0, r, A(0), A(100)); c.stroke(); c.strokeStyle = K.r; c.beginPath(); c.arc(x, y0, r, A(100), A(110)); c.stroke();
      c.strokeStyle = col; this.lw(0.5); c.beginPath(); for (let k = 0; k <= 10; k++) { const q = A(k * 10), l = k % 5 ? 0.86 : 0.78; c.moveTo(x + Math.cos(q) * r, y0 + Math.sin(q) * r); c.lineTo(x + Math.cos(q) * r * l, y0 + Math.sin(q) * r * l); } c.stroke();
      const q = A(E.n2); c.strokeStyle = E.n2 > 100 ? K.r : K.g; this.lw(1.1); c.beginPath(); c.moveTo(x - Math.cos(q) * r * 0.12, y0 - Math.sin(q) * r * 0.12); c.lineTo(x + Math.cos(q) * r * 0.94, y0 + Math.sin(q) * r * 0.94); c.stroke();
      // lever position: open triangle outside the arc
      const t = A(E.lv * 100), px = x + Math.cos(t) * r * 1.06, py = y0 + Math.sin(t) * r * 1.06; c.strokeStyle = K.c; this.lw(0.5); c.beginPath(); c.moveTo(px, py); c.lineTo(px + Math.cos(t + 0.5) * u * 2.6, py + Math.sin(t + 0.5) * u * 2.6); c.lineTo(px + Math.cos(t - 0.5) * u * 2.6, py + Math.sin(t - 0.5) * u * 2.6); c.closePath(); c.stroke();
      this._box(x, y0 + r * 0.9, u * 15.4, u * 6, E.n2.toFixed(1), 4.9, E.st === 'off' ? K.dim : K.g, K.w); this.t(String(i + 1), x, y0 - r * 0.32, 4, K.w);
      [[Math.round(E.egt), E.egt > 880 ? K.y : K.g], [E.ff, K.g], [E.oil, E.run && E.oil < 20 ? K.y : K.g], [E.thr, K.g]].forEach(([v, k], j) => this._box(x, h * (0.335 + j * 0.082), u * 18, u * 6.6, String(v), 4.8, E.st === 'off' ? K.dim : k, K.dim));
      if (!E.run) this.t({ off: 'OFF', crank: 'CRANK', light: 'LIGHT' }[E.st] || E.st, x, y0 + r * 0.28, 3.6, K.y);
    }
    this.ln(w * 0.02, h * 0.64, w * 0.98, h * 0.64, K.dim, 0.4); const L = this._alerts(d); L.warn.slice(0, 5).forEach((m, i) => this.t(m, w * 0.04, h * (0.682 + i * 0.053), 4.4, L.red(m) ? K.r : K.y, 'left')); if (!L.warn.length) this.t('NO ALERTS', w * 0.04, h * 0.682, 4.2, K.dim, 'left'); L.st.slice(0, 4).forEach((m, i) => this.t(m, w * 0.96, h * (0.682 + i * 0.053), 4.2, K.w, 'right'));
    this.t(`FUEL ${grp(num(d.eng?.fuel) * LB)} LB`, w * 0.96, h * 0.9, 4.4, K.g, 'right');
  }
  _box(x, y, bw, bh, s, sz, col, edge) { const c = this.c; c.fillStyle = '#04070c'; c.fillRect(x - bw / 2, y - bh / 2, bw, bh); c.strokeStyle = edge; this.lw(0.35); c.strokeRect(x - bw / 2, y - bh / 2, bw, bh); this.t(s, x + bw / 2 - this.u * 1.2, y + this.u * 0.2, sz, col, 'right'); }
  // ---------- ENG: four tall bars ----------
  bENG(d) {
    const { c, w, h, u } = this, y1 = h * 0.62, bh = h * 0.45, Y = (v) => y1 - (clamp(v, 0, 110) / 110) * bh; this.t('ENGINES   N2 %', w * 0.5, h * 0.045, 4.4, K.w);
    for (let i = 0; i < 4; i++) {
      const x = w * (0.17 + i * 0.22), bw = w * 0.13, E = this._eng(d, i), idle = 62; this.t(String(i + 1), x, h * 0.115, 4.8, K.g);
      c.fillStyle = '#0a1430'; c.fillRect(x - bw / 2, Y(110), bw, bh); c.fillStyle = K.b; c.fillRect(x - bw / 2, Y(E.n2), bw, y1 - Y(E.n2)); c.fillStyle = '#d9c84a'; const t = Math.min(E.n2, idle * 0.55); c.fillRect(x - bw / 2, Y(t), bw, y1 - Y(t));
      c.strokeStyle = K.w; this.lw(0.4); c.strokeRect(x - bw / 2, Y(110), bw, bh); c.beginPath(); for (let k = 10; k < 110; k += 10) { c.moveTo(x - bw / 2, Y(k)); c.lineTo(x - bw / 2 + bw * (k % 50 ? 0.16 : 0.3), Y(k)); } c.stroke(); this.ln(x - bw / 2, Y(100), x + bw / 2, Y(100), K.r, 0.7);
      const l = Y(E.lv * 100); c.fillStyle = K.c; c.beginPath(); c.moveTo(x + bw / 2, l); c.lineTo(x + bw / 2 + u * 2.4, l - u * 1.5); c.lineTo(x + bw / 2 + u * 2.4, l + u * 1.5); c.closePath(); c.fill();
      [[E.n2.toFixed(1), K.w, 5], [String(Math.round(E.egt)), E.egt > 880 ? K.y : K.g, 4.6], [String(E.ff), K.g, 4.6]].forEach(([v, k, z], j) => this.t(v, x, h * (0.67 + j * 0.07), z, E.st === 'off' ? K.dim : k)); this.t(E.run ? 'RUN' : E.st.toUpperCase(), x, h * 0.888, 3.8, E.run ? K.g : K.y);
    }
    for (const [v, s] of [[100, '100'], [50, '50'], [0, '0']]) this.t(s, w * 0.09, Y(v), 3.6, K.w, 'right'); [['N2', 0.67], ['EGT', 0.74], ['FF', 0.81]].forEach(([s, y]) => this.t(s, w * 0.015, h * y, 3.6, K.c, 'left'));
  }
  // ---------- FCS ----------
  bFCS(d) {
    const { c, w, h, u } = this, s = d.surf || {}, f = d.fcs || {};
    const cx = w * 0.5, cy = h * 0.38, L = w * 0.44;
    this.wingPath(cx, cy, L); c.fillStyle = 'rgba(95,184,255,0.07)'; c.fill(); c.strokeStyle = K.w; this.lw(0.6); c.stroke();
    const el = num(s.elevator), ai = num(s.aileron), yaw = num(s.rudder), sb = num(d.sb);
    const def = { I: [el * 22 - ai * 10, el * 22 + ai * 10], M: [el * 22 - ai * 20, el * 22 + ai * 20], O: [el * 22 - ai * 25, el * 22 + ai * 25] };
    for (const [poly, n] of ELEV) for (const sd of [1, -1]) {
      const deg = def[n][sd > 0 ? 0 : 1];
      this.poly(poly, cx, cy, L, sd); c.fillStyle = Math.abs(deg) > 2 ? 'rgba(86,240,124,0.55)' : 'rgba(86,240,124,0.18)'; c.fill(); c.strokeStyle = K.g; this.lw(0.3); c.stroke();
      const [px, py] = poly[2]; this.t(`${deg >= 0 ? 'U' : 'D'}${Math.abs(deg).toFixed(0)}`, cx + px * L * sd, cy + py * L + u * 4, 3.9, K.g);
    }
    for (const sd of [1, -1]) {
      const open = clamp(sb * 45 + Math.max(0, sd * yaw) * 45, 0, 60);
      this.poly(RUD, cx, cy, L, sd); c.fillStyle = open > 2 ? 'rgba(255,198,52,0.6)' : 'rgba(86,240,124,0.15)'; c.fill(); c.strokeStyle = open > 2 ? K.y : K.g; c.stroke();
      this.t(`${open.toFixed(0)}°`, cx + sd * 0.95 * L, cy + 0.47 * L, 3.9, open > 2 ? K.y : K.g);
    }
    this.poly(GLAS, cx, cy, L); c.fillStyle = 'rgba(86,240,124,0.25)'; c.fill(); c.strokeStyle = K.g; c.stroke();
    this.t('GLAS', cx, cy + 0.41 * L, 3.6, K.c);
    this.t('DRAG RUDDERS', cx, cy + 0.56 * L, 3.8, K.c); this.t('FLIGHT CONTROLS', cx, h * 0.05, 4.4, K.w);
    const still = num(d.cas, num(d.r && d.r.ias)) < 40; // no air flow: the vanes hang down
    const rows = [['NZ', num(f.nzF, 1).toFixed(2)], ['AOA', still ? '--' : num(f.alpha).toFixed(1)], ['BETA', still ? '--' : num(f.beta).toFixed(1)], ['MODE', String(f.mode || 'UA').toUpperCase()]];
    rows.forEach(([a, b], i) => { this.t(a, w * (0.06 + i * 0.24), h * 0.73, 3.8, K.c, 'left'); this.t(b, w * (0.06 + i * 0.24), h * 0.79, 5, K.g, 'left'); });
    this.t('FLCS', w * 0.06, h * 0.875, 3.8, K.c, 'left'); ['A', 'B', 'C', 'D'].forEach((q, i) => { this.t(q, w * (0.34 + i * 0.16), h * 0.875, 4.2, K.w); this.check(w * (0.385 + i * 0.16), h * 0.875, u * 2.4, K.g); });
  }
  // ---------- FUEL ----------
  bFUEL(d) {
    const { c, w, h, u } = this, e = d.eng || {};
    const fuel = num(e.fuel), MAX = 75750, frac = clamp(fuel / MAX, 0, 1);
    const cx = w * 0.5, cy = h * 0.34, L = w * 0.44;
    this.wingPath(cx, cy, L); c.strokeStyle = K.w; this.lw(0.5); c.stroke();
    const tanks = [[[0.14, -0.38], [0.42, -0.12], [0.42, 0.12], [0.16, 0.12]], [[0.46, -0.08], [0.78, 0.18], [0.66, 0.2], [0.46, 0.2]]];
    const shares = [0.6, 0.4];
    tanks.forEach((p, i) => {
      const f = clamp(frac * (i ? 0.92 : 1.08), 0, 1);
      for (const sd of [1, -1]) {
        this.poly(p, cx, cy, L, sd); c.fillStyle = `rgba(86,240,124,${0.12 + 0.45 * f})`; c.fill(); c.strokeStyle = K.g; this.lw(0.3); c.stroke();
        const mx = p.reduce((a, q) => a + q[0], 0) / 4, my = p.reduce((a, q) => a + q[1], 0) / 4;
        this.t((fuel * shares[i] / 2 * LB / 1000).toFixed(1), cx + mx * L * sd, cy + my * L, 4.6, K.w);
      }
    });
    const ff = num(e.fuelFlow) * 3600 * LB, endur = ff > 1 ? fuel * LB / ff : 0;
    const rows = [['TOTAL', grp(fuel * LB) + ' LB'], ['FLOW', grp(ff) + ' PPH'], ['ENDUR', endur ? `${Math.floor(endur)}:${String(Math.floor((endur % 1) * 60)).padStart(2, '0')}` : '--:--'], ['GW', grp(num(d.gw) * LB) + ' LB'], ['CG', (31.5 + (1 - frac) * 1.2).toFixed(1) + ' %MAC']];
    this.t('FUEL', w * 0.04, h * 0.05, 4.4, K.w, 'left'); this.t('LB X 1000', w * 0.96, h * 0.05, 3.8, K.c, 'right'); rows.forEach(([a, b], i) => { this.t(a, w * 0.08, h * (0.6 + i * 0.066), 4.2, K.c, 'left'); this.t(b, w * 0.92, h * (0.6 + i * 0.066), 5, K.g, 'right'); });
  }
  // ---------- WPN ----------
  bWPN(d) {
    const { c, w, h, u } = this, b2 = d.b2 || {};
    const n = Math.max(0, Math.round(num(b2.bombs))), max = num(b2.bombMax, 24), per = Math.ceil(max / 2);
    const bp = clamp(num(d.bayPos), 0, 1), door = bp < 0.03 ? 'CLSD' : bp > 0.97 ? 'OPEN' : 'TRAN';
    for (const sd of [-1, 1]) {
      const bx = w * (0.5 + sd * 0.22), by = h * 0.29, R = w * 0.135;
      const left = sd < 0 ? Math.ceil(n / 2) : Math.floor(n / 2);
      c.strokeStyle = bp > 0.03 ? K.y : K.w; this.lw(0.4); c.strokeRect(bx - R * 1.25, by - R * 1.25, R * 2.5, R * 2.5);
      c.strokeStyle = K.dim; c.beginPath(); c.arc(bx, by, R * 0.25, 0, Math.PI * 2); c.stroke();
      for (let i = 0; i < per; i++) {
        const q = i / per * Math.PI * 2 - Math.PI / 2, px = bx + Math.cos(q) * R * 0.85, py = by + Math.sin(q) * R * 0.85;
        c.beginPath(); c.arc(px, py, R * 0.16, 0, Math.PI * 2);
        if (i < left) { c.fillStyle = K.g; c.fill(); } else { c.strokeStyle = K.dim; this.lw(0.3); c.stroke(); }
      }
      this.t(sd < 0 ? 'LEFT BAY' : 'RIGHT BAY', bx, by - R * 1.48, 4, K.c);
      this.t(door, bx, by + R * 1.55, 4.6, bp < 0.03 ? K.g : K.y);
    }
    const rows = [['STORE', 'GB-500'], ['QTY', `${n}/${max}`], ['MODE', 'CCIP'], ['RELEASE', b2.armed ? (bp > 0.85 ? 'READY' : 'BAY CLSD') : 'SAFE'], ['IMPACT', b2.ccipRange ? (b2.ccipRange / 1852).toFixed(1) + ' NM' : '---']];
    rows.forEach(([a, b], i) => { this.t(a, w * 0.08, h * (0.575 + i * 0.062), 4.1, K.c, 'left'); this.t(b, w * 0.92, h * (0.575 + i * 0.062), 4.8, b === 'SAFE' || b === 'BAY CLSD' ? K.y : K.g, 'right'); });
    this.tb(b2.armed ? 'MASTER ARM' : 'ARM SAFE', w * 0.5, h * 0.89, 4.6, b2.armed ? K.y : K.w);
  }
  // ---------- SYS ----------
  bSYS(d) {
    const { c, w, h, u } = this, e = d.eng || {}, es = e.e || [];
    this.t('HYDRAULICS', w * 0.5, h * 0.05, 4.2, K.w);
    for (let i = 0; i < 4; i++) {
      const x = w * (0.16 + i * 0.227), on = es[i]?.state === 'run', p = on ? 4000 : Math.round(num(es[i]?.n2) * 30);
      c.strokeStyle = on ? K.g : K.dim; this.lw(0.5); c.strokeRect(x - w * 0.095, h * 0.09, w * 0.19, h * 0.17); this.t(`SYS ${i + 1}`, x, h * 0.128, 3.9, K.c); this.t(String(p), x, h * 0.2, 5.4, on ? K.g : K.y);
    }
    this.t('ELECTRICAL', w * 0.5, h * 0.315, 4.2, K.w);
    for (let i = 0; i < 4; i++) {
      const x = w * (0.16 + i * 0.227), on = es[i]?.state === 'run' && num(es[i]?.n2) > 60;
      c.strokeStyle = on ? K.g : K.dim; this.lw(0.5); c.beginPath(); c.arc(x, h * 0.44, w * 0.082, 0, Math.PI * 2); c.stroke(); this.t(`GEN ${i + 1}`, x, h * 0.415, 3.7, K.c); this.t(on ? '115 V' : 'OFF', x, h * 0.47, 4.2, on ? K.g : K.y); this.ln(x, h * 0.44 + w * 0.082, x, h * 0.6, on ? K.g : K.dim, 0.6);
    }
    const bus = es.some((x) => x.state === 'run' && x.n2 > 60); this.ln(w * 0.07, h * 0.6, w * 0.93, h * 0.6, bus ? K.g : e.battery ? K.y : K.dim, 1.2); this.t('AC BUS', w * 0.5, h * 0.565, 3.7, K.c);
    [['BATTERY', e.battery ? 'ON' : 'OFF', e.battery], ['APU', String(e.apu || 'off').toUpperCase(), e.apu === 'on'], ['OXYGEN', '92 %', true], ['CABIN ALT', '8000 FT', true]].forEach(([a, b, ok], i) => { this.t(a, w * 0.08, h * (0.67 + i * 0.066), 4.1, K.c, 'left'); this.t(b, w * 0.92, h * (0.67 + i * 0.066), 4.8, ok ? K.g : K.y, 'right'); });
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
    const q = d.com || { sel: 0, buf: '', page: 0, f: ['251.300', '311.000', '11.175', 'CH 07', 'NET A'] }, N = ['COM1', 'COM2', 'HF', 'SAT', 'L16'];
    this.t(q.page ? 'STATUS' : 'RADIO', w * 0.05, h * 0.075, 8.8, '#c8ffc8', 'left'); this.t(`${hhmm(d.time)}Z`, w * 0.95, h * 0.075, 8.8, G, 'right'); this.ln(0, h * 0.14, w, h * 0.14, '#2f9a3c', 0.5);
    if (q.page) ['HQ   WOD 07', 'IFF  MODE 4', 'L16  NET A', 'GPS  M-CODE', 'EMCON  4'].forEach((s, i) => this.t(s, w * 0.05, h * (0.23 + i * 0.13), 9.2, G, 'left')); else N.forEach((s, i) => { if (i === q.sel) { this.c.fillStyle = '#0f4a1c'; this.c.fillRect(w * 0.02, h * (0.23 + i * 0.13) - h * 0.058, w * 0.96, h * 0.118); } this.t(s, w * 0.05, h * (0.23 + i * 0.13), 9.6, i === q.sel ? '#c8ffc8' : G, 'left'); this.t(q.f[i], w * 0.95, h * (0.23 + i * 0.13), 9.6, i === q.sel ? '#c8ffc8' : G, 'right'); });
    this.t('> ' + q.buf + '_', w * 0.05, h * 0.92, 9.6, '#c8ffc8', 'left');
  }
  // ---------- POS (gear / bay / drag rudder position strip, centre stack) ----------
  bPOS(d) {
    const { c, w, h } = this, Y = '#ffcc33';
    const cols = [['GEAR', num(d.gear)], ['BAY', num(d.bayPos)], ['RUD', num(d.sb)]];
    cols.forEach(([lab, v], i) => {
      const x = w * (0.18 + i * 0.32), y0 = h * 0.07, bh = h * 0.8, bw = w * 0.13, q = clamp(v, 0, 1); c.strokeStyle = Y; c.lineWidth = Math.max(1, w * 0.012); c.beginPath(); for (let k = 0; k <= 10; k++) { const y = y0 + (bh * k) / 10, l = k % 5 ? 0.05 : 0.085; c.moveTo(x - bw / 2 - w * 0.015, y); c.lineTo(x - bw / 2 - w * 0.015 - w * l, y); } c.stroke();
      c.fillStyle = '#2a2206'; c.fillRect(x - bw / 2, y0, bw, bh); c.fillStyle = Y; c.fillRect(x - bw / 2, y0 + bh * (1 - q), bw, bh * q); c.fillStyle = '#ff5a2a'; c.fillRect(x - bw * 0.75, y0 + bh * (1 - q) - h * 0.008, bw * 1.5, h * 0.016); this.t(lab, x, h * 0.935, 11, Y);
    });
  }
  // ---------- ENG7: orange segment readouts (N2 / EGT x4) ----------
  bENG7(d) {
    const { c, w, h } = this, e = d.eng || {}, es = e.e || [], O = '#ff8a1e';
    c.fillStyle = '#120600'; c.fillRect(0, 0, w, h); void es; const L = ['RPM', 'EGT', 'FF', 'OIL'];
    for (let j = 0; j < 4; j++) { const y = h * (0.135 + j * 0.243); this.t(L[j], w * 0.012, y, 12, '#c46a18', 'left'); for (let i = 0; i < 4; i++) { const x = w * (0.235 + i * 0.212), E = this._eng(d, i), v = [E.n2.toFixed(1), Math.round(E.egt), E.ff, E.oil][j]; c.fillStyle = 'rgba(255,120,30,0.17)'; c.fillRect(x - w * 0.098, y - h * 0.105, w * 0.196, h * 0.21); this.t(String(v), x + w * 0.088, y + h * 0.008, 20, O, 'right'); } }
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
