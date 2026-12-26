// Display pages of the C-17A flight deck (c17xcockpit.js): the four multifunction displays (PFD, ND, MAP, ENG, engine oil,
// CFG, FPLN), the four mission computer displays on the pedestal, the copilot's head-up display and the sheet of small
// readouts (AFCS windows, radio panels, standby engine display, warning and caution panel, fuel, hydraulic and air rows of
// the overhead panel). Drawn like the real ones: near black screens, thin vector lines, small block letters (vfont.js).
// Sources of the layout: photographs of the flight deck (engine and oil pages, radio panels, navigation display) and the
// page masks of the Delta Simulations C-17. All numbers come from the simulator (d = cockpit data of main.js).
import { strokeText, textW, norm } from './vfont.js';

export const MFD_W = 1000, MFD_H = 964, MCD_H = 824;
export const C17X_PAGES = ['PFD', 'ND', 'MAP', 'ENG', 'OIL', 'CFG', 'FPLN'];
const K = { bg: '#02030a', w: '#eff3f0', c: '#3fd3ec', g: '#2fe35a', y: '#ffe640', a: '#ffae22', r: '#ff3a2c', m: '#ff5ae6', sky: '#2a56dc', gnd: '#875a0e', dim: '#76828a', led: '#5cf06e', am: '#ffb53e' };
const D2R = Math.PI / 180, NM = 1852, LB = 2.20462, PPH = 7936.6, FT = 3.28084, RANGES = [10, 20, 40, 80, 160, 320];
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => ((a % 360) + 360) % 360, rel = (a) => ((a + 540) % 360) - 180;
const p3 = (v) => String(Math.round(wrap(v)) % 360).padStart(3, '0');
const hhmm = (t, s = false) => { t = ((t % 24) + 24) % 24; const h = Math.floor(t), m = Math.floor((t - h) * 60), x = Math.floor(((t - h) * 60 - m) * 60); return [h, m, ...(s ? [x] : [])].map((v) => String(v).padStart(2, '0')).join(s ? ':' : ''); };

// the four F117-PW-100, from the state of the engine model (engine.js)
export function engineData(d) {
  const e = d.eng || {}, es = e.e || [];
  return [0, 1, 2, 3].map((i) => {
    const q = es[i] || {}, n2 = num(q.n2), st = q.state || 'off', lit = st === 'run' || st === 'light', n1 = lit ? clamp(24 + (n2 - 62) * 2.05, 14, 104) : n2 * 0.34, f = clamp((n1 - 24) / 80, 0, 1), k = lit ? 1 : clamp(n2 / 60, 0, 1);
    return { st, lit, n1, n2: lit ? 58 + (n2 - 62) * 1.05 : n2, epr: lit ? 1 + 0.72 * f ** 1.6 : 1, egt: lit ? 385 + 235 * f ** 1.25 : 18 + n2 * 2.4, ff: lit ? Math.max(1150, num(q.thrust) * num(e.sfc, 9.4e-6) * PPH) : 0, oilP: k * (38 + 30 * f), oilT: lit ? 62 + 34 * f : 18 + n2 * 0.4, oilQ: 27 - 2 * k };
  });
}
export const fuelLb = (d) => num(d.eng?.fuel) * LB;

// messages of the warning and caution panel: [warnings], [cautions], [advisories]
export function alerts(d) {
  const w = d.warn || [], W = [], C = [], A = [], es = (d.eng?.e || []).map((e) => e.state), any = es.some((s) => s === 'run'), air = !d.onGround;
  if (w.includes('FIRE')) W.push('ENGINE FIRE'); if (w.includes('PULL UP')) W.push('PULL UP'); if (w.includes('AOA')) W.push('STALL'); if (w.includes('OVERSPEED')) W.push('OVERSPEED'); if (w.includes('GEAR')) W.push('GEAR NOT DOWN');
  es.forEach((s, i) => { if (s === 'off' && (any || air)) C.push(`ENG ${i + 1} OUT`); else if (s === 'crank' || s === 'light') A.push(`ENG ${i + 1} START`); });
  if (w.includes('BINGO')) C.push('FUEL LOW'); if (!any && d.eng?.apu !== 'on') C.push('GENERATORS OFF'); if (num(d.sb) > 0.04 && air) C.push('SPEED BRAKES'); if (num(d.bayPos) > 0.02 && air && num(d.r?.ias) > 200) C.push('RAMP OPEN');
  if (d.parking) A.push('PARK BRAKE ON'); if (d.eng?.apu === 'on') A.push('APU ON'); else if (d.eng?.apu === 'start') A.push('APU START'); if (num(d.bayPos) > 0.97) A.push('RAMP OPEN'); else if (num(d.bayPos) > 0.02) A.push('RAMP MOVING');
  if (num(d.gear) > 0.98) A.push('GEAR DOWN'); else if (num(d.gear) > 0.02) A.push('GEAR MOVING'); if (num(d.flap) > 0.02) A.push('SLATS EXT'); if (d.landLight) A.push('LANDING LTS'); if (num(d.rev) > 0.05) A.push('REVERSERS'); if (d.ap?.on) A.push('AUTOPILOT'); if (d.ap?.at) A.push('AUTOTHROTTLE');
  return [W, C, A];
}

export class C17Pages {
  constructor(world) { this.world = world || {}; this.ri = { ND: 2, MAP: 2 }; this.fd = true; }

  // a click on the glass itself: the range pages change their scale
  osbHit(page, u, v) {
    if (page !== 'ND' && page !== 'MAP') return null;
    if (v > 0.45) return null; const up = u > 0.5; this.ri[page] = clamp((this.ri[page] ?? 2) + (up ? -1 : 1), 0, RANGES.length - 1); return up ? 'range-' : 'range+';
  }

  // ---------------------------------------------------------------------------------------------- drawing tools
  begin(ctx, w, W, bg) { const k = (this.k = w / W); this.c = ctx; ctx.setTransform(k, 0, 0, k, 0, 0); ctx.globalAlpha = 1; ctx.lineCap = 'butt'; ctx.lineJoin = 'bevel'; /* (round ends cost more in the software raster and do not show at this size) */ if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, 4000); } }
  pen(col, lw = 3) { const c = this.c; c.strokeStyle = col; c.lineWidth = Math.max(1.05 / this.k, lw); c.beginPath(); }
  l(...p) { const c = this.c; c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); }
  line(col, lw, ...p) { this.pen(col, lw); this.l(...p); this.c.stroke(); }
  fill(col, ...p) { const c = this.c; c.fillStyle = col; c.beginPath(); this.l(...p); c.closePath(); c.fill(); }
  poly(bg, col, lw, ...p) { const c = this.c; this.pen(col, lw); this.l(...p); c.closePath(); if (bg) { c.fillStyle = bg; c.fill(); } c.stroke(); }
  rect(col, lw, x, y, w, h, bg) { this.poly(bg, col, lw, x, y, x + w, y, x + w, y + h, x, y + h); }
  circ(col, lw, x, y, r, a0 = 0, a1 = 360) { this.pen(col, lw); this.c.arc(x, y, r, a0 * D2R, a1 * D2R); this.c.stroke(); }
  t(s, x, y, h, col, al = 'left', lw = 0, sx = 1) { this.pen(col, lw || h * 0.105); strokeText(this.c, s, x, y, h, al, sx); this.c.stroke(); }
  tw(s, h) { return textW(norm(s), h); }
  // drum of digits: the last two figures of an altitude or the last of a speed roll through a window
  drum(v, step, digits, x, y, h, gap, col) { const n = Math.floor(v / step), f = v / step - n, m = 10 ** digits; for (let i = -1; i <= 2; i++) this.t(String((((n + i) * step) % m + m) % m).padStart(digits, '0'), x, y - (i - f) * gap, h, col, 'center'); }

  draw(ctx, w, h, page, d) {
    ctx.save(); this.begin(ctx, w, MFD_W, K.bg); this.H = h / this.k;
    try { this['p' + page]?.(d || {}); } catch (e) { ctx.restore(); ctx.save(); this.begin(ctx, w, MFD_W); this.t('NO DATA', 498, 480, 50, K.a, 'center'); if (!this.warned) { this.warned = 1; console.warn('C-17 page', page, e); } }
    ctx.restore();
  }

  // nearest runway approach in front of the aircraft: deviations in dots (runway beacons of the world)
  ils(d) {
    const T = num(d.simTime); if (this._il && Math.abs(T - this._il.t) < 0.3) return this._il.v;
    const o = d.own || {}, r = d.r || {}, alt = num(r.altitude) / FT, hdg = num(r.heading); let best = null, b = 9;
    for (const n of this.world.navaids || []) {
      if (n.type !== 'ILS' || !n.threshold || n.course == null) continue; const dx = num(o.x) - n.threshold[0], dz = num(o.z) - n.threshold[2]; if (Math.abs(dx) + Math.abs(dz) > 50000) continue;
      const c = n.course * D2R, s = -(dx * Math.sin(c) - dz * Math.cos(c)), lat = dx * Math.cos(c) + dz * Math.sin(c); if (s < -600 || s > 33000 || Math.abs(rel(hdg - n.course)) > 80) continue;
      const loc = Math.atan2(lat, Math.max(600, s + 3000)) / D2R; if (Math.abs(loc) > 12) continue; const q = Math.abs(loc) / 12 + Math.max(0, s) / 66000; if (q < b) { b = q; best = { id: n.id, rwy: n.runway, crs: n.course, x: n.threshold[0], z: n.threshold[2], dme: Math.hypot(dx, dz) / NM, loc: clamp(loc / 1.25, -2.4, 2.4), gs: clamp((Math.atan2(alt - num(n.elev), Math.max(120, s + 300)) / D2R - num(n.gsAngle, 3)) / 0.35, -2.4, 2.4) }; }
    }
    this._il = { t: T, v: best }; return best;
  }

  // ---------------------------------------------------------------------------------------------- primary flight display
  pPFD(d) {
    const c = this.c, r = d.r || {}, ap = d.ap || {}, cas = num(d.cas, num(r.ias)), alt = num(r.altitude), vs = num(r.vsi), pitch = num(r.pitch), bank = num(r.bank), hdg = num(r.heading), al = num(r.alpha), cx = 498, cy = 400, R = 264, SX = 229, ppd = 14.8, gam = pitch - al;
    const T = num(d.simTime), il = num(d.gear) > 0.5 || num(r.altitude) < 6000 ? this.ils(d) : null;
    // attitude, cut like the source: a ball with straight sides
    const th = Math.acos(SX / R) / D2R; c.save(); c.beginPath(); c.arc(cx, cy, R, (180 + th) * D2R, (360 - th) * D2R); c.arc(cx, cy, R, th * D2R, (180 - th) * D2R); c.closePath(); c.clip();
    c.translate(cx, cy); c.rotate(-bank * D2R); c.translate(0, clamp(pitch, -80, 80) * ppd); c.fillStyle = K.sky; c.fillRect(-700, -2600, 1400, 2600); c.fillStyle = K.gnd; c.fillRect(-700, 0, 1400, 2600); this.line(K.w, 3.5, -700, 0, 700, 0);
    this.pen(K.w, 3); for (let p = Math.max(-85, Math.ceil((pitch - 21) / 5) * 5); p <= Math.min(85, pitch + 21); p += 5) {
      if (!p) continue; const y = -p * ppd, x1 = p % 10 ? 149 : 168, k = p > 0 ? 17 : -17;
      if (p > 0) this.l(-67, y, -x1, y, -x1, y + k), this.l(67, y, x1, y, x1, y + k); else { for (const s of [-1, 1]) { const n = 3, L = (x1 - 67) / (n * 2 - 1); for (let i = 0; i < n; i++) this.l(s * (67 + 2 * i * L), y, s * (67 + (2 * i + 1) * L), y); this.l(s * x1, y, s * x1, y + k); } }
      if (!(p % 10)) { strokeText(c, Math.abs(p), -x1 - 14, y, 25, 'right'); strokeText(c, Math.abs(p), x1 + 14, y, 25, 'left'); }
    } c.stroke(); c.restore();
    // bank scale and pointer, side slip
    this.pen(K.w, 3.5); for (const a of [10, 20, 30, 40, 50, 60]) for (const s of [-1, 1]) { const t = s * a * D2R, q = a % 30 ? 300 : 312; this.l(cx + Math.sin(t) * 284, cy - Math.cos(t) * 284, cx + Math.sin(t) * q, cy - Math.cos(t) * q); } c.stroke();
    this.poly(null, K.w, 3.5, cx, cy - 286, cx - 20, cy - 318, cx + 20, cy - 318);
    c.save(); c.translate(cx, cy); c.rotate(-bank * D2R); this.fill(Math.abs(bank) > 45 ? K.a : K.w, 0, -278, -17, -246, 17, -246); const sl = clamp(num(r.slip), -0.3, 0.3) * 160; this.poly(null, K.w, 3, sl - 19, -240, sl + 19, -240, sl + 21, -230, sl - 21, -230); c.restore();
    // flight path vector, steering bars, aircraft symbol
    if (cas > 40) { const y = cy + clamp(al * Math.cos(bank * D2R), -15, 15) * ppd; this.pen(K.g, 4); c.moveTo(cx + 15, y); c.arc(cx, y, 15, 0, 7); this.l(cx - 40, y, cx - 15, y); this.l(cx + 15, y, cx + 40, y); this.l(cx, y - 15, cx, y - 30); c.stroke(); }
    if (ap.on && this.fd) { const bc = clamp(rel(num(ap.hdg, hdg) - hdg) * 1.5, -25, 25), gc = clamp((num(ap.alt, alt) - alt) / FT / 40, -6, 6), x = cx + clamp((bc - bank) * 4, -120, 120), y = cy - clamp((gc - gam) * ppd, -120, 120); this.pen(K.m, 5); this.l(x, cy - 105, x, cy + 105); this.l(cx - 105, y, cx + 105, y); c.stroke(); }
    for (const [col, lw] of [['#000', 13], [K.w, 6.5]]) { this.pen(col, lw); this.l(cx - 128, cy, cx - 58, cy, cx - 58, cy + 22); this.l(cx + 128, cy, cx + 58, cy, cx + 58, cy + 22); c.stroke(); } this.rect(K.w, 3, cx - 6, cy - 6, 12, 12, '#000');
    // radio altitude, localizer and glide slope
    const ra = num(d.ra, NaN); if (ra < 2500) { const v = ra > 100 ? Math.round(ra / 10) * 10 : Math.max(0, Math.round(ra)); this.t(String(v), cx, 640, 42, ra < 500 && !d.onGround ? K.a : K.w, 'center', 5); }
    if (il && !d.onGround) {
      this.pen(K.w, 3); for (const i of [-2, -1, 1, 2]) { c.moveTo(cx + i * 50 + 7, 704); c.arc(cx + i * 50, 704, 7, 0, 7); c.moveTo(758 + 7, cy + i * 62); c.arc(758, cy + i * 62, 7, 0, 7); } this.l(cx, 688, cx, 720); this.l(744, cy, 772, cy); c.stroke();
      const dia = (x, y) => this.poly(K.m, K.m, 2, x - 13, y, x, y - 17, x + 13, y, x, y + 17); dia(cx - il.loc * 50, 704); dia(758, cy + il.gs * 62); this.t(`${il.id || ''} ${il.rwy || ''}`, 252, 700, 25, K.g); this.t(`DME ${il.dme.toFixed(1)}`, 252, 734, 25, K.g);
    }
    this._speed(d, cas, al, T); this._alt(d, alt, vs);
    // heading tape
    c.save(); c.beginPath(); c.rect(253, 856, 490, 108); c.clip(); this.pen(K.w, 3); for (let a = Math.ceil((hdg - 24) / 5) * 5; a <= hdg + 24; a += 5) { const x = cx + (a - hdg) * 11.1; this.l(x, 862, x, a % 10 ? 876 : 888); if (!(a % 10)) strokeText(c, String(Math.round(wrap(a) / 10) % 36).padStart(2, '0'), x, 912, 32, 'center'); } this.l(253, 862, 743, 862); c.stroke();
    if (ap.hdg != null) { const x = cx + clamp(rel(ap.hdg - hdg) * 11.1, -245, 245); this.poly(K.m, K.m, 2, x - 24, 858, x - 24, 838, x - 9, 838, x, 854, x + 9, 838, x + 24, 838, x + 24, 858); } c.restore();
    this.poly(null, K.g, 4.5, cx, 858, cx - 17, 812, cx + 17, 812);
    this.t(p3(hdg), cx, 780, 40, K.w, 'center', 4.5);
    // annunciations: thrust | roll | pitch
    const x3 = [180, cx, 815], dest = d.wpts?.[0]?.name, md = [ap.at ? 'SPEED' : num(d.throttle) > 0.97 ? 'TOGA' : '', ap.on ? (ap.nav && dest ? 'LNAV' : 'HDG HOLD') : '', ap.on ? (Math.abs(num(ap.alt) - alt) < 120 ? 'ALT HOLD' : num(ap.alt) > alt ? 'CLIMB' : 'DESCEND') : ''];
    md.forEach((s, i) => s && this.t(s, x3[i], 30, 28, K.g, 'center')); if (ap.on) this.t('AP', cx - 200, 62, 24, K.c, 'center'); if (ap.at) this.t('ATS', cx + 200, 62, 24, K.c, 'center');
    // corners
    this.t(`M ${num(r.mach).toFixed(3).replace(/^0/, '')}`, 14, 690, 34, K.w); this.t('GS', 14, 740, 24, K.c); this.t(String(Math.round(num(r.gs))), 100, 740, 32, K.w); this.t('TAS', 14, 784, 24, K.c); this.t(String(Math.round(num(r.tas))), 100, 784, 32, K.w);
    const fl = num(d.flap); this.t('FLAP', 14, 850, 24, K.c); this.t(fl < 0.03 ? '0' : fl > 0.97 ? 'FULL' : `${Math.round(fl * 40)}°`, 122, 850, 30, num(d.cas) > 200 && fl > 0.6 ? K.a : K.w); const gr = num(d.gear); this.t('GEAR', 14, 896, 24, K.c); this.t(gr > 0.98 ? 'DOWN' : gr < 0.02 ? 'UP' : 'MOVING', 122, 896, 30, gr > 0.02 && gr < 0.98 ? K.a : K.w); if (num(d.sb) > 0.03) this.t(`SPLR ${Math.round(num(d.sb) * 100)}`, 14, 940, 28, K.a);
    this.t('29.92', 988, 690, 34, K.w, 'right'); this.t('IN HG', 988, 726, 22, K.c, 'right'); this.t('V/S', 768, 784, 24, K.c); this.t(`${vs > 40 ? '+' : vs < -40 ? '-' : ''}${Math.round(Math.abs(vs) / 50) * 50}`, 988, 784, 34, vs < -2500 && ra < 2500 ? K.a : K.w, 'right');
    this.t('G', 768, 850, 24, K.c); this.t(num(r.gload, 1).toFixed(1), 988, 850, 30, K.w, 'right'); this.t('AOA', 768, 896, 24, K.c); this.t(al.toFixed(1), 988, 896, 30, al > 13 && cas > 60 ? K.r : K.w, 'right');
    if ((d.warn || []).includes('PULL UP')) this.t('PULL UP', cx, 540, 54, K.r, 'center', 8); else if ((d.warn || []).includes('AOA')) this.t('STALL', cx, 540, 54, K.r, 'center', 8);
  }
  _speed(d, cas, al, T) {
    const c = this.c, cy = 400, k = 4.7, ap = d.ap || {}, r = d.r || {}, fl = num(d.flap), v = Math.max(30, cas), y = (s) => cy - (s - v) * k;
    c.save(); c.beginPath(); c.rect(4, 151, 200, 498); c.clip(); c.fillStyle = '#0a0d1a'; c.fillRect(4, 151, 146, 498); this.pen(K.w, 3); this.l(150, 100, 150, 700);
    for (let s = Math.max(30, Math.ceil((v - 56) / 10) * 10); s <= v + 56; s += 10) { this.l(132, y(s), 150, y(s)); if (!(s % 20) && Math.abs(y(s) - cy) > 78) strokeText(c, s, 122, y(s), 30, 'right'); } c.stroke();
    // limits: maximum speed (also flaps and gear), slowest speed from the angle of attack, 10 s trend
    const vmo = fl > 0.6 ? 180 : fl > 0.05 ? 215 : num(d.gear) > 0.05 ? 250 : Math.min(350, num(r.mach) > 0.3 ? (cas * 0.825) / num(r.mach) : 350), y1 = y(vmo); this.pen(K.r, 9); for (let q = y1; q > 120; q -= 26) this.l(159, q, 159, q - 13); c.stroke();
    if (!d.onGround && cas > 60) { const a0 = 5 + 16 * fl, vm = cas * Math.sqrt(clamp((al + a0) / (14.5 + a0), 0.05, 1.6)); this.line(K.a, 9, 159, y(vm * 1.12), 159, y(vm)); this.line(K.r, 9, 159, y(vm), 159, 700); }
    const L = this._tr; if (!L || T < L.t || T - L.t > 0.4) { const q = L && T > L.t && T - L.t < 3 ? (cas - L.v) / (T - L.t) : 0; this._tr = { t: T, v: cas, a: L && L.t < T ? L.a + (q - L.a) * 0.4 : q }; } const tr = clamp(num(this._tr.a) * 10, -50, 50); if (Math.abs(tr) > 4 && cas > 50) { const q = y(v + tr), s = tr > 0 ? 1 : -1; this.pen(K.g, 4); this.l(172, cy, 172, q); this.l(163, q + 12 * s, 172, q, 181, q + 12 * s); c.stroke(); }
    const mark = (s, t, col = K.c) => { if (Math.abs(s - v) < 54) { this.line(col, 4, 150, y(s), 166, y(s)); this.t(t, 170, y(s), 22, col); } }; if (d.onGround || cas < 170) { if (d.onGround) { mark(125, 'R'); mark(135, '2'); } else mark(120, 'RF'); } if (fl < 0.05 && !d.onGround) mark(200, 'F');
    if (ap.spd != null) { const q = clamp(y(ap.spd), 153, 647); this.poly(null, K.m, 4, 150, q, 170, q - 14, 186, q - 14, 186, q + 14, 170, q + 14); } c.restore();
    this.poly(K.bg, K.w, 3.5, 6, 364, 92, 364, 92, 338, 138, 338, 138, 372, 168, 400, 138, 428, 138, 462, 92, 462, 92, 436, 6, 436); const n = Math.max(0, cas); this.t(String(Math.floor(n / 10)), 86, cy, 44, K.w, 'right', 5); c.save(); c.beginPath(); c.rect(94, 340, 42, 120); c.clip(); this.drum(n, 1, 1, 115, cy, 44, 56, K.w); c.restore();
    if (ap.spd != null) this.t(String(Math.round(ap.spd)), 78, 122, 38, ap.at ? K.m : K.w, 'center', 4.5);
  }
  _alt(d, alt, vs) {
    const c = this.c, cy = 400, k = 0.186, ap = d.ap || {}, y = (a) => cy - (a - alt) * k;
    c.save(); c.beginPath(); c.rect(776, 151, 222, 498); c.clip(); c.fillStyle = '#0a0d1a'; c.fillRect(812, 151, 184, 498); this.pen(K.w, 3); this.l(812, 100, 812, 700);
    for (let a = Math.ceil((alt - 1360) / 100) * 100; a <= alt + 1360; a += 100) { const b = !(a % 500); this.l(812, y(a), b ? 834 : 826, y(a)); if (b && Math.abs(y(a) - cy) > 78) strokeText(c, a, 988, y(a), 30, 'right'); } c.stroke();
    const gnd = num(d.ra, NaN) < 2500 ? alt - num(d.ra) : NaN; if (isFinite(gnd)) { const q = y(gnd); this.pen(K.y, 3); for (let i = 0; i < 26; i++) this.l(812, q + 14 + i * 20, 834, q + i * 20); this.l(812, q, 996, q); c.stroke(); }
    if (ap.alt != null) { const q = clamp(y(ap.alt), 153, 647); this.poly(null, K.m, 4, 812, q, 792, q - 14, 778, q - 14, 778, q + 14, 792, q + 14); } c.restore();
    this.poly(K.bg, K.w, 3.5, 782, 400, 812, 366, 912, 366, 912, 338, 990, 338, 990, 462, 912, 462, 912, 434, 812, 434);
    const a = Math.max(-990, alt), s = a < 0 ? -1 : 1, q = Math.abs(a), th = Math.floor(q / 1000), hu = Math.floor((q % 1000) / 100); if (s < 0) this.t('-', 824, cy, 36, K.w); if (th) this.t(String(th), 874, cy, 42, K.w, 'right', 5); this.t(String(hu), 906, cy, 36, K.w, 'right', 4); c.save(); c.beginPath(); c.rect(914, 340, 74, 120); c.clip(); this.drum(q, 20, 2, 951, cy, 34, 46, K.w); c.restore();
    if (ap.alt != null) this.t(String(Math.round(ap.alt)), 900, 122, 38, ap.on ? K.m : K.w, 'center', 4.5);
  }

  // ---------------------------------------------------------------------------------------------- navigation display
  _P(d, x, y, R, rng) { const o = d.own || {}, h = num(d.r?.heading, num(o.heading)) * D2R, ch = Math.cos(h), sh = Math.sin(h), k = R / (rng * NM), ox = num(o.x), oz = num(o.z); return (px, pz) => { const dx = px - ox, dz = pz - oz; return [x + (dx * ch + dz * sh) * k, y + (-dx * sh + dz * ch) * k]; }; }
  _leg(d, p) { const o = d.own || {}, dx = p.x - num(o.x), dz = p.z - num(o.z), D = Math.hypot(dx, dz) / NM; return { D, brg: wrap(Math.atan2(dx, -dz) / D2R), h: D / Math.max(90, num(d.r?.gs)) }; }
  _route(d, P, x, y, inside) {
    const w = d.wpts || [], c = this.c; if (!w.length) return; const q = w.map((p) => P(p.x, p.z)); this.pen(K.m, 4); this.l(x, y, q[0][0], q[0][1]); c.stroke(); if (q.length > 1) { this.pen(K.w, 3); this.l(...q.flat()); c.stroke(); }
    q.forEach(([a, b], i) => { if (!inside(a, b)) return; const col = i ? K.w : K.m; this.poly(K.bg, col, 3.5, a, b - 17, a + 5, b - 5, a + 17, b, a + 5, b + 5, a, b + 17, a - 5, b + 5, a - 17, b, a - 5, b - 5); this.t(w[i].name, a + 22, b + 20, 27, col); });
  }
  _apts(d, P, hdg, R, rng, inside) {
    const used = [], wn = new Set((d.wpts || []).map((p) => p.name)); for (const a of this.world.airports || []) { const [x, y] = P(a.x, a.z); if (!inside(x, y)) continue; this.pen(K.c, 3); this.c.moveTo(x + 11, y); this.c.arc(x, y, 11, 0, 7); for (const rw of a.runways || []) { const L = Math.max(18, (num(rw.length, 2500) / NM) * R / rng / 2), t = (num(rw.heading) - hdg) * D2R; this.l(x - Math.sin(t) * L, y + Math.cos(t) * L, x + Math.sin(t) * L, y - Math.cos(t) * L); } this.c.stroke(); if (!wn.has(a.id) && !used.some((q) => Math.abs(q[0] - x) < 92 && Math.abs(q[1] - y) < 30)) { this.t(a.id, x + 18, y - 18, 24, K.c); used.push([x, y]); } }
  }
  _plane(x, y, s = 1, col = K.w) { this.pen(col, 3.5); this.l(x, y - 34 * s, x + 6 * s, y - 22 * s, x + 6 * s, y - 8 * s, x + 40 * s, y + 8 * s, x + 40 * s, y + 14 * s, x + 6 * s, y + 8 * s, x + 5 * s, y + 30 * s, x + 17 * s, y + 38 * s, x, y + 36 * s, x - 17 * s, y + 38 * s, x - 5 * s, y + 30 * s, x - 6 * s, y + 8 * s, x - 40 * s, y + 14 * s, x - 40 * s, y + 8 * s, x - 6 * s, y - 8 * s, x - 6 * s, y - 22 * s, x, y - 34 * s); this.c.stroke(); }
  _top(d, hdg, rng) {
    const r = d.r || {}, w = d.wpts?.[0], g = w && this._leg(d, w); this.rect(K.w, 3, 18, 14, 184, 60); this.t(`GS ${Math.round(num(r.gs))}`, 110, 44, 28, K.w, 'center'); this.t(`TAS ${Math.round(num(r.tas))}`, 22, 100, 27, K.w);
    this.rect(K.w, 3.5, 410, 14, 176, 72); this.t(p3(hdg), 498, 50, 48, K.g, 'center', 5.5); this.t('HDG', 396, 50, 25, K.g, 'right'); this.t('MAG', 600, 50, 25, K.g);
    this.rect(K.w, 3, 786, 14, 198, 60); if (g) { this.t(`${g.D < 100 ? g.D.toFixed(1) : Math.round(g.D)} NM`, 885, 44, 27, K.m, 'center'); this.t(w.name, 980, 100, 27, K.m, 'right'); this.t(`${p3(g.brg)}°`, 980, 136, 27, K.w, 'right'); this.t(hhmm(num(d.time, 12) + num(d.simTime) / 3600 + g.h), 980, 172, 27, K.w, 'right'); }
    const [wd, ws] = String(d.wind || '0/0').split('/').map(Number); this.t(`${p3(wd)}/${num(ws)}`, 22, 136, 27, K.g); const c = this.c, t = (wd + 180 - hdg) * D2R; c.save(); c.translate(60, 190); c.rotate(t); this.pen(K.g, 4); this.l(0, 30, 0, -30); this.l(-9, -16, 0, -30, 9, -16); c.stroke(); c.restore();
    this.t(`RNG ${rng}`, 22, 938, 28, K.c);
  }
  pND(d) {
    const c = this.c, r = d.r || {}, ap = d.ap || {}, hdg = num(r.heading, num(d.own?.heading)), cx = 498, cy = 515, R = 365, rng = RANGES[this.ri.ND], P = this._P(d, cx, cy, R, rng), inside = (x, y) => Math.hypot(x - cx, y - cy) < R - 8;
    this._top(d, hdg, rng);
    c.save(); c.beginPath(); c.arc(cx, cy, R - 2, 0, 7); c.clip(); c.setLineDash([3, 13]); this.circ(K.w, 3.5, cx, cy, R / 2); c.setLineDash([]); this._apts(d, P, hdg, R, rng, inside); const il = this.ils(d); if (il) { const [x, y] = P(il.x, il.z), t = (il.crs + 180 - hdg) * D2R, L = (10 / rng) * R; this.line(K.g, 3, x, y, x + Math.sin(t) * L, y - Math.cos(t) * L); } this._route(d, P, cx, cy, inside); c.restore();
    this.circ(K.w, 4, cx, cy, R); this.pen(K.w, 3); c.save(); c.translate(cx, cy); c.rotate(-hdg * D2R); for (let a = 0; a < 360; a += 5) { const t = a * D2R, q = a % 10 ? 14 : 26; this.l(Math.sin(t) * R, -Math.cos(t) * R, Math.sin(t) * (R - q), -Math.cos(t) * (R - q)); } for (let a = 0; a < 360; a += 30) { c.save(); c.rotate(a * D2R); strokeText(c, a % 90 ? String(a / 10).padStart(2, '0') : 'NESW'[a / 90], 0, -R + 52, 34, 'center'); c.restore(); } c.restore(); c.stroke();
    this.pen(K.w, 4); for (const a of [45, 90, 135, 180, 225, 270, 315]) { const t = a * D2R; this.l(cx + Math.sin(t) * (R + 10), cy - Math.cos(t) * (R + 10), cx + Math.sin(t) * (R + 38), cy - Math.cos(t) * (R + 38)); } this.l(cx, 90, cx, cy - R + 40); c.stroke();
    if (ap.hdg != null) { c.save(); c.translate(cx, cy); c.rotate((ap.hdg - hdg) * D2R); this.poly(K.m, K.m, 2, -24, -R - 4, -24, -R - 26, -9, -R - 26, 0, -R - 8, 9, -R - 26, 24, -R - 26, 24, -R - 4); if (ap.on) { c.setLineDash([12, 14]); this.line(K.m, 3, 0, -40, 0, -R); c.setLineDash([]); } c.restore(); }
    this._plane(cx, cy, 1); this.t(String(rng / 2), cx + R / 2 * 0.71 + 6, cy + R / 2 * 0.71 + 14, 24, K.c); if (il) { this.t(`ILS ${il.id} ${il.rwy}`, 980, 902, 27, K.g, 'right'); this.t(`CRS ${p3(il.crs)}  ${il.dme.toFixed(1)}`, 980, 938, 27, K.g, 'right'); }
  }
  pMAP(d) {
    const c = this.c, r = d.r || {}, hdg = num(r.heading), cx = 498, cy = 690, R = 560, rng = RANGES[this.ri.MAP], P = this._P(d, cx, cy, R, rng), inside = (x, y) => x > 10 && x < 990 && y > 100 && y < 955;
    this.t('ZOOM', 20, 34, 28, K.dim); this.t('OUT', 34, 72, 28, K.dim); this.t('ZOOM', 980, 34, 28, K.dim, 'right'); this.t('IN', 962, 72, 28, K.dim, 'right');
    c.save(); c.beginPath(); c.rect(4, 96, 990, 864); c.clip(); c.setLineDash([3, 13]); this.circ('#8d989c', 3, cx, cy, R / 2); this.circ('#8d989c', 3, cx, cy, R); c.setLineDash([]); this._apts(d, P, hdg, R, rng, inside); this._route(d, P, cx, cy, inside); c.restore();
    c.save(); c.translate(cx, cy); c.rotate(-hdg * D2R); this.pen(K.w, 3); for (let a = 0; a < 360; a += 30) { const t = a * D2R; this.l(Math.sin(t) * R, -Math.cos(t) * R, Math.sin(t) * (R + 12), -Math.cos(t) * (R + 12)); } c.stroke(); for (let a = 0; a < 360; a += 30) if (Math.abs(rel(a - hdg)) < 48) { c.save(); c.rotate(a * D2R); this.t(a % 90 ? String(a / 10).padStart(2, '0') : 'NESW'[a / 90], 0, -R + 26, 28, K.w, 'center'); c.restore(); } c.restore();
    this.rect(K.w, 4, 412, 12, 172, 74); this.fill(K.w, 484, 88, 512, 88, 498, 104); this.t(p3(hdg), 498, 50, 48, K.w, 'center', 5.5); this._plane(cx, cy, 1); this.t(`${rng} NM`, cx + 12, cy - R + 60, 25, K.c); this.t(String(rng / 2), cx + 12, cy - R / 2 + 26, 25, K.c);
    const w = d.wpts?.[0]; if (w) { const g = this._leg(d, w); this.t(w.name, 20, 912, 28, K.m); this.t(`${g.D.toFixed(1)} NM  ${p3(g.brg)}°`, 20, 944, 26, K.w); }
  }

  // ---------------------------------------------------------------------------------------------- engines
  // the open dials of the engine pages: 188 degrees from lower left over the top, figures at the lower right
  _dial(x, y, R, f, txt, o = {}) {
    const c = this.c, A = (k) => (130 + clamp(k, 0, 1.02) * 188) * D2R; this.pen(o.col || K.w, 4.5); c.arc(x, y, R, A(0), A(1)); c.stroke();
    for (const [k, col] of o.marks || []) { const a = A(k); this.line(col, 6, x + Math.cos(a) * R, y + Math.sin(a) * R, x + Math.cos(a) * (R + 18), y + Math.sin(a) * (R + 18)); } if (o.cmd != null) { const a = A(o.cmd); this.line(K.c, 5, x + Math.cos(a) * (R + 5), y + Math.sin(a) * (R + 5), x + Math.cos(a) * (R + 20), y + Math.sin(a) * (R + 20)); }
    const a = A(f); this.line(o.nc || K.w, 5.5, x + Math.cos(a) * 8, y + Math.sin(a) * 8, x + Math.cos(a) * (R - 7), y + Math.sin(a) * (R - 7)); this.t(txt, x + 82, y + 40, 32, o.nc || K.w, 'right', 3.6);
  }
  pENG(d) {
    const E = engineData(d), X = [140, 318, 672, 850], rows = [['EPR', '', 215], ['N1', '% RPM', 375], ['N2', '% RPM', 535], ['EGT', '°C', 695]], rev = num(d.rev), th = num(d.throttle), air = !d.onGround;
    this.t('LIMIT', 30, 44, 32, K.w); this.t('RATING', 30, 86, 32, K.c); this.t(th > 0.96 ? 'TOGA' : air && num(d.r?.vsi) > 400 ? 'CLB' : air ? 'CRZ' : 'T/O', 236, 44, 32, K.g); this.t(th > 0.96 ? '1.72' : air ? '1.58' : '1.68', 236, 86, 32, K.g);
    for (const [a, b, y] of rows) { this.t(a, 498, y - (b ? 14 : 0), 34, K.w, 'center'); if (b) this.t(b, 498, y + 28, 27, K.c, 'center'); } this.t('FF', 498, 818, 34, K.w, 'center'); this.t('PPH', 498, 858, 27, K.c, 'center');
    E.forEach((e, i) => {
      const x = X[i], hot = e.egt > 630, nc = e.lit || e.st === 'crank' ? K.w : K.dim;
      this._dial(x, 215, 74, (e.epr - 0.9) / 0.9, e.epr.toFixed(2), { nc, marks: [[0.93, K.r]], cmd: e.lit ? (0.1 + 0.72 * th ** 1.4) / 0.9 : null }); this._dial(x, 375, 74, e.n1 / 115, e.n1.toFixed(1), { nc, marks: [[0.93, K.r]] }); this._dial(x, 535, 74, e.n2 / 115, e.n2.toFixed(1), { nc, marks: [[0.46, K.y], [0.93, K.r]] }); this._dial(x, 695, 74, e.egt / 720, String(Math.round(e.egt)), { nc: hot ? K.r : nc, marks: [[0.87, K.y], [0.93, K.r]] });
      this.t(String(Math.round(e.ff / 20) * 20), x + 12, 838, 36, nc, 'center', 4);
      if (rev > 0.03) { this.circ(K.y, 4, x, 104, 38); this.t(rev > 0.95 ? 'REV' : 'UNLK', x, 104, 20, K.y, 'center'); } else if (e.st === 'crank' || e.st === 'light') this.t(e.st === 'crank' ? 'START' : 'IGN', x, 116, 26, K.g, 'center'); else if (e.st === 'off') this.t('OFF', x, 116, 26, K.a, 'center');
      this.t(String(i + 1), x, 902, 26, K.dim, 'center');
    });
    this.t('FUEL', 30, 940, 25, K.c); this.t(`${Math.round(fuelLb(d) / 100) * 100} LB`, 146, 940, 29, fuelLb(d) < 14000 ? K.a : K.w); this.t('GW', 640, 940, 25, K.c); this.t(`${(num(d.gw) * LB / 1000).toFixed(1)}K LB`, 700, 940, 29, K.w);
  }
  pOIL(d) {
    const E = engineData(d), X = [140, 318, 672, 850]; this.t('ENGINE OIL', 498, 60, 38, K.c, 'center'); for (const [a, b, y] of [['PRESS', 'PSI', 215], ['TEMP', '°C', 395], ['QTY', 'QTS', 575]]) { this.t(a, 498, y - 16, 34, K.c, 'center'); this.t(b, 498, y + 26, 27, K.c, 'center'); }
    E.forEach((e, i) => { const x = X[i], nc = e.lit || e.n2 > 3 ? K.w : K.dim; this._dial(x, 215, 74, e.oilP / 100, String(Math.round(e.oilP)), { nc: e.lit && e.oilP < 25 ? K.a : nc, marks: [[0.25, K.r], [0.32, K.y]] }); this._dial(x, 395, 74, e.oilT / 180, String(Math.round(e.oilT)), { nc, marks: [[0.86, K.y], [0.93, K.r]] }); this._dial(x, 575, 74, e.oilQ / 32, String(Math.round(e.oilQ)), { nc, marks: [[0.2, K.y]] });
      this.t(String(Math.round(num(d.used?.[i]) * LB / 10) * 10), x + 12, 760, 36, K.w, 'center', 4); this.t(String(i + 1), x, 902, 26, K.dim, 'center'); });
    this.t('FUEL', 498, 742, 34, K.c, 'center'); this.t('USED', 498, 784, 34, K.c, 'center'); this.t('LB', 498, 824, 26, K.c, 'center');
  }

  // ---------------------------------------------------------------------------------------------- configuration: aircraft from behind
  pCFG(d) {
    const c = this.c, s = d.surf || {}, fl = num(d.flap), sb = num(d.sb), ail = clamp(num(s.aileron), -1, 1), el = clamp(num(s.elevator), -1, 1), ru = clamp(num(s.rudder), -1, 1), trim = num(d.trim);
    this.t('CONFIG', 30, 44, 34, K.c);
    this.pen(K.w, 4); this.l(381, 193, 615, 193, 615, 208, 381, 208, 381, 193); this.l(489, 208, 489, 446, 156, 446, 134, 428, 122, 440, 130, 461, 440, 461); this.l(507, 208, 507, 446, 840, 446, 862, 428, 874, 440, 866, 461, 556, 461); c.moveTo(556, 461); c.bezierCurveTo(576, 560, 540, 560, 498, 560); c.bezierCurveTo(456, 560, 420, 560, 440, 461); c.stroke();
    // scales: rudder, elevator, aileron
    this.pen(K.w, 3); this.l(424, 112, 424, 93, 572, 93, 572, 112); this.l(498, 82, 498, 112); this.l(461, 93, 461, 106); this.l(535, 93, 535, 106); this.l(706, 102, 730, 102, 730, 249, 706, 249); this.l(700, 212, 738, 212); this.l(712, 139, 730, 139); this.l(712, 176, 730, 176); this.l(922, 375, 946, 375, 946, 520, 922, 520); this.l(916, 447, 956, 447); this.l(930, 411, 946, 411); this.l(930, 484, 946, 484); c.stroke();
    for (const [t, x, y, a] of [['10', 424, 132, 'center'], ['0', 498, 132, 'center'], ['10', 572, 132, 'center'], ['15', 696, 102, 'right'], ['0', 690, 212, 'right'], ['5', 696, 249, 'right'], ['10', 912, 375, 'right'], ['0', 906, 447, 'right'], ['10', 912, 520, 'right']]) this.t(t, x, y, 24, K.w, a);
    const q = (x, y, a) => { const v = a === 'd' ? [x, y, x - 11, y - 20, x + 11, y - 20] : [x, y, x + 20, y - 11, x + 20, y + 11]; this.fill(K.g, ...v); }; q(498 + ru * 74, 90, 'd'); q(740, 212 - (el > 0 ? el * 110 : el * 37), 'r'); q(958, 447 - ail * 73, 'r');
    // moving surfaces: green bars out of the outline
    const bar = (x, w, y, h) => { if (Math.abs(h) > 1.5) { c.fillStyle = K.g; c.fillRect(x, Math.min(y, y + h), w, Math.abs(h)); } }; bar(381, 94, el > 0 ? 191 : 210, -el * 26); bar(521, 94, el > 0 ? 191 : 210, -el * 26); bar(170, 90, ail > 0 ? 463 : 444, ail * 30); bar(736, 90, ail > 0 ? 444 : 463, -ail * 30); bar(ru > 0 ? 509 : 487, 0.1 + ru * 34, 250, 120); for (const x of [270, 352, 566, 648]) bar(x, 74, 463, fl * 46); for (const x of [270, 352, 566, 648]) bar(x, 74, 444, -sb * 40);
    // figures below
    const cell = (x, y, t, v, col = K.g) => { this.t(t, x, y, 25, K.c); this.t(v, x, y + 40, 33, col, 'left', 4); }, g = num(d.gear), gt = g > 0.98 ? 'DOWN' : g < 0.02 ? 'UP' : 'TRANSIT', gc = g > 0.02 && g < 0.98 ? K.a : K.g, ramp = num(d.bayPos);
    cell(40, 640, 'SLATS', fl > 0.02 ? 'EXT' : 'RET'); cell(250, 640, 'FLAPS', fl < 0.03 ? 'UP' : `${Math.round(fl * 40)}°`); cell(470, 640, 'SPOILERS', sb < 0.03 ? 'RET' : `${Math.round(sb * 100)} %`, sb > 0.03 && !d.onGround ? K.a : K.g); cell(740, 640, 'STAB TRIM', `${Math.abs(trim * 8 + 3).toFixed(1)} ${trim * 8 + 3 < 0 ? 'DN' : 'UP'}`);
    this.t('GEAR', 40, 750, 25, K.c); for (const [x, y, t] of [[214, 750, 'N'], [134, 806, 'L'], [294, 806, 'R']]) { this.rect(gc, 3.5, x - 36, y - 22, 72, 44); this.t(gt[0], x + 8, y, 27, gc, 'center'); this.t(t, x - 20, y, 20, K.dim, 'center'); }
    cell(470, 750, 'RAMP', ramp < 0.02 ? 'CLOSED' : ramp > 0.97 ? 'OPEN' : `${Math.round(ramp * 100)} %`, ramp > 0.02 ? K.a : K.g); cell(740, 750, 'PARK BRAKE', d.parking ? 'ON' : 'OFF', d.parking ? K.a : K.g); cell(40, 870, 'GROSS WT', `${Math.round(num(d.gw) * LB / 100) * 100}`, K.w); cell(300, 870, 'FUEL', `${Math.round(fuelLb(d) / 100) * 100}`, K.w); cell(520, 870, 'CG', `${(34.6 + Math.sin(num(d.gw) / 9000) * 1.2).toFixed(1)} %`, K.w); cell(780, 870, 'BRAKES', d.brake > 0.05 ? 'ON' : 'OFF', K.w);
  }

  pFPLN(d) {
    const w = d.wpts || [], t0 = num(d.time, 12) + num(d.simTime) / 3600; this.t('FLIGHT PLAN', 30, 44, 36, K.c); this.t(hhmm(t0, true), 970, 44, 32, K.w, 'right'); this.line(K.dim, 2.5, 24, 84, 976, 84);
    for (const [s, x, a] of [['WPT', 30, 'left'], ['BRG', 480, 'right'], ['NM', 680, 'right'], ['ETA', 850, 'right'], ['FUEL', 976, 'right']]) this.t(s, x, 116, 25, K.dim, a);
    const ff = engineData(d).reduce((a, e) => a + e.ff, 0); let ox = d.own?.x, oz = d.own?.z, D = 0; w.slice(0, 11).forEach((p, i) => { const dx = p.x - num(ox), dz = p.z - num(oz), L = Math.hypot(dx, dz) / NM; D += L; ox = p.x; oz = p.z; const h = D / Math.max(90, num(d.r?.gs)), y = 172 + i * 58, col = i ? K.w : K.m; this.t(p.name, 30, y, 34, col); this.t(`${p3(Math.atan2(dx, -dz) / D2R)}°`, 480, y, 31, col, 'right'); this.t(L.toFixed(1), 680, y, 31, col, 'right'); this.t(hhmm(t0 + h), 850, y, 31, col, 'right'); this.t(((fuelLb(d) - ff * h) / 1000).toFixed(1), 976, y, 31, col, 'right'); });
    this.line(K.dim, 2.5, 24, 846, 976, 846); this.t(`GW ${(num(d.gw) * LB / 1000).toFixed(1)}`, 30, 886, 30, K.w); this.t(`FUEL ${(fuelLb(d) / 1000).toFixed(1)}`, 300, 886, 30, K.w); this.t(`FF ${(ff / 1000).toFixed(1)} KPPH`, 560, 886, 30, K.w); this.t(`GS ${Math.round(num(d.r?.gs))}`, 30, 930, 30, K.w); this.t(`WIND ${d.wind || '---'}`, 300, 930, 30, K.g); if (d.mission) this.t(String(d.mission), 560, 930, 27, K.g);
  }

  // ---------------------------------------------------------------------------------------------- mission computer displays (pedestal)
  mcd(ctx, w, i, d) {
    ctx.save(); this.begin(ctx, w, 1000, '#020403'); const r = d.r || {}, G = K.g, A = K.am, row = (n) => 122 + n * 62, T = (s, x, n, col = G, al = 'left', h = 35) => this.t(s, x, row(n), h, col, al), head = (s, p) => { this.t(s, 40, 48, 38, A); this.t(p, 960, 48, 28, G, 'right'); }, wp = d.wpts || [], t0 = num(d.time, 12) + num(d.simTime) / 3600;
    try {
      if (i === 0) { // route
        head('PROGRESS', '1/2'); T('TO', 40, 0, G, 'left', 25); T('DTG', 420, 0, G, 'left', 25); T('ETE', 640, 0, G, 'left', 25); T('FUEL', 830, 0, G, 'left', 25); const ff = engineData(d).reduce((a, e) => a + e.ff, 0);
        wp.slice(0, 4).forEach((p, k) => { const g = this._leg(d, p), m = Math.round(g.h * 60); T(p.name, 40, 1 + k, k ? G : A); T(g.D.toFixed(0), 520, 1 + k, k ? G : A, 'right'); T(`${Math.floor(m / 60)}+${String(m % 60).padStart(2, '0')}`, 760, 1 + k, k ? G : A, 'right'); T(((fuelLb(d) - ff * g.h) / 1000).toFixed(1), 960, 1 + k, k ? G : A, 'right'); });
        T(`WIND ${d.wind || '---'}`, 40, 6); T(`TAS ${Math.round(num(r.tas))}`, 960, 6, G, 'right'); T(`ALT ${Math.round(num(r.altitude) / 100) * 100}`, 40, 7); T(`GS ${Math.round(num(r.gs))}`, 960, 7, G, 'right'); T('<INDEX', 40, 9.6, A); T('ACTIVATE>', 960, 9.6, A, 'right');
      } else if (i === 1) { // take-off / landing data
        const m = num(d.gw), vs = 100 * Math.sqrt(m / 200000); head('TOLD', 'ACT'); T('GROSS WT', 40, 0, G, 'left', 25); T(`${(m * LB / 1000).toFixed(1)}`, 40, 0.75, A); T('FUEL', 520, 0, G, 'left', 25); T(`${(fuelLb(d) / 1000).toFixed(1)}`, 520, 0.75, A);
        T('V ROTATE', 40, 2.2, G, 'left', 25); T(`${Math.round(vs * 1.25)} KT`, 40, 2.95); T('V2', 520, 2.2, G, 'left', 25); T(`${Math.round(vs * 1.35)} KT`, 520, 2.95); T('V APPROACH', 40, 4.4, G, 'left', 25); T(`${Math.round(vs * 1.2)} KT`, 40, 5.15); T('LDG DIST', 520, 4.4, G, 'left', 25); T(`${Math.round((900 + m / 230) * FT / 100) * 100} FT`, 520, 5.15);
        T('FLAPS', 40, 6.6, G, 'left', 25); T(num(d.flap) > 0.9 ? 'FULL' : num(d.flap) > 0.6 ? '3/4' : num(d.flap) > 0.3 ? '1/2' : '0', 40, 7.35, A); T('TEMP', 520, 6.6, G, 'left', 25); T(`${Math.round(15 - num(r.altitude) * 0.00198)} °C`, 520, 7.35); T('<RETURN', 40, 9.6, A); T('LANDING>', 960, 9.6, A, 'right');
      } else if (i === 2) { // inertial units
        const g = this.world.geo, o = d.own || {}, ll = g?.toLatLon ? g.toLatLon(num(o.x), num(o.z)) : null, dm = (v, p, n) => { const a = Math.abs(v), q = Math.floor(a); return `${p[v < 0 ? 1 : 0]}${String(q).padStart(n, '0')}°${((a - q) * 60).toFixed(1).padStart(4, '0')}`; }, pos = ll ? `${dm(ll[0], 'NS', 2)} ${dm(ll[1], 'EW', 3)}` : `X${Math.round(num(o.x))} Z${Math.round(num(o.z))}`;
        head('IRU SENSORS', '1/1'); for (let k = 0; k < 4; k++) { T(`IRU${k + 1}`, 40, k * 1.45, A, 'left', 30); T('NAV', 960, k * 1.45, G, 'right', 30); T(pos, 40, k * 1.45 + 0.72, G, 'left', 33); } T(`TRK ${p3(num(r.heading))}  GS ${Math.round(num(r.gs))}`, 40, 6.4); T('GPS ALIGNED', 40, 7.4, G); T('<INDEX', 40, 9.6, A); T('RETURN>', 960, 9.6, A, 'right');
      } else { // communication
        head('COMM', 'PRESETS'); [['UHF 1', '349.400', 'ACT'], ['UHF 2', '275.200', 'STBY'], ['VHF 1', '121.800', 'ACT'], ['VHF 2', '120.750', 'STBY'], ['HF 1', '11.175', 'USB'], ['SATCOM', 'CH 04', 'LOG ON'], ['IFF', 'M3 4615', 'STBY']].forEach(([a, b, q], k) => { T(a, 40, k * 1.05, G); T(b, 640, k * 1.05, q === 'ACT' ? A : G, 'right'); T(q, 960, k * 1.05, G, 'right', 29); }); T(hhmm(t0, true) + 'Z', 40, 8.2, G); T('<INDEX', 40, 9.6, A); T('XFER>', 960, 9.6, A, 'right');
      }
    } catch (e) { if (!this.warned2) { this.warned2 = 1; console.warn('C-17 MCD', i, e); } } ctx.restore();
  }

  // copilot's head-up display: green on clear, 1000 x 1290 units over the whole glass
  hud(ctx, w, h, d) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h); this.begin(ctx, w, 1000); const c = this.c, r = d.r || {}, G = '#46ff6a', cas = num(d.cas, num(r.ias)), pitch = num(r.pitch), bank = num(r.bank), hdg = num(r.heading), cx = 500, cy = 620, ppd = 42;
    c.save(); c.beginPath(); c.rect(190, 260, 620, 760); c.clip(); c.translate(cx, cy); c.rotate(-bank * D2R); c.translate(0, pitch * ppd); this.pen(G, 5); for (let p = Math.ceil((pitch - 12) / 5) * 5; p <= pitch + 12; p += 5) { const y = -p * ppd, L = p ? 150 : 420; this.l(-L, y, -50, y, ...(p ? [] : [])); this.l(50, y, L, y); if (p) { strokeText(c, Math.abs(p), -L - 14, y, 30, 'right'); strokeText(c, Math.abs(p), L + 14, y, 30, 'left'); } } c.stroke(); c.restore();
    const y = cy + clamp(num(r.alpha), -10, 10) * ppd; this.pen(G, 6); c.moveTo(cx + 20, y); c.arc(cx, y, 20, 0, 7); this.l(cx - 58, y, cx - 20, y); this.l(cx + 20, y, cx + 58, y); this.l(cx, y - 20, cx, y - 42); c.stroke(); this.rect(G, 5, 40, cy - 34, 150, 68); this.t(String(Math.round(cas)), 115, cy, 44, G, 'center'); this.rect(G, 5, 800, cy - 34, 180, 68); this.t(String(Math.round(num(r.altitude) / 10) * 10), 890, cy, 42, G, 'center');
    this.pen(G, 5); for (let a = Math.ceil((hdg - 14) / 5) * 5; a <= hdg + 14; a += 5) { const x = cx + (a - hdg) * 20; this.l(x, 190, x, a % 10 ? 204 : 218); if (!(a % 10)) strokeText(c, String(Math.round(wrap(a) / 10) % 36).padStart(2, '0'), x, 162, 34, 'center'); } this.l(cx, 246, cx - 14, 226, cx + 14, 226, cx, 246); c.stroke(); this.t(`VS ${Math.round(num(r.vsi) / 50) * 50}`, 960, cy + 74, 32, G, 'right'); const ra = num(d.ra, NaN); if (ra < 2500) this.t(`R ${Math.round(ra / 10) * 10}`, 960, cy + 124, 36, G, 'right'); ctx.restore();
  }

  // ---------------------------------------------------------------------------------------------- sheet of small readouts, 1024 x 1024 pixels
  // text into one window of the sheet: as large as it fits, narrowed when it is long
  win(s, x0, y0, x1, y1, col = K.led, k = 0.62, al = 'center') {
    const c = this.c, h = (y1 - y0) * k; c.fillStyle = '#030504'; c.fillRect(x0 - 5, y0 - 5, x1 - x0 + 10, y1 - y0 + 10); s = String(s ?? ''); if (!s) return;
    const sx = Math.min(1, (x1 - x0 - h * 0.5) / this.tw(s, h)), x = al === 'center' ? (x0 + x1) / 2 : al === 'right' ? x1 - h * 0.25 : x0 + h * 0.25; this.t(s, x, (y0 + y1) / 2, h, col, al, h * 0.13, sx);
  }
  // part: afcs | radio | eng | wap | ovhd | ped; clears and draws only its own windows; on = false: dark
  info(ctx, w, part, d, on = true, ox = 0, oy = 0) { // ox, oy: corner of the piece of the sheet that ctx shows
    ctx.save(); this.begin(ctx, w, 1024); const c = this.c; c.translate(-ox, -oy); const ap = d.ap || {}, o = (v) => (on ? v : ''), G = K.g, A = K.am, T = (s, x, y, h, col, al = 'left', sx = 1) => this.t(s, x, y, h, col, al, h * 0.13, sx), box = (x0, y0, x1, y1, bg = '#030504') => { c.fillStyle = bg; c.fillRect(x0, y0, x1 - x0, y1 - y0); };
    try {
      if (part === 'afcs') {
        const v = ap.vs != null ? Math.round(ap.vs / 100) * 100 : null; this.win(o(this.api || '3.0'), 13, 521, 63, 571, K.led, 0.5); this.win(o(ap.spd != null ? Math.round(ap.spd) : '---'), 83, 521, 221, 571, K.led, 0.72); this.win(o(ap.hdg != null ? p3(ap.hdg) : '---'), 245, 521, 340, 571, K.led, 0.72);
        this.win(o(v == null ? '----' : `${v < 0 ? '-' : '+'}${String(Math.abs(v)).padStart(4, '0')}`), 364, 521, 501, 571, K.led, 0.66); this.win(o(ap.alt != null ? Math.round(ap.alt / 100) * 100 : '-----'), 526, 521, 622, 571, K.led, 0.66);
      } else if (part === 'radio') {
        box(6, 756, 332, 1024, '#050403'); if (on) {
          T('COM1', 78, 800, 32, A); ['COM', 'UHF', 'VHF', 'HF'].forEach((s, k) => T(s, 18, [790, 834, 878, 922][k], 15, G)); ['NAV', 'TAC', 'ADF', 'IFF'].forEach((s, k) => T(s, 320, [790, 834, 878, 922][k], 15, G, 'right'));
          this.rect(A, 3, 160, 850, 112, 70); T('ACT', 216, 866, 14, A, 'center'); T('121.8', 216, 896, 27, A, 'center', 0.84); T('STBY', 108, 880, 14, A, 'center'); T('120.75', 108, 904, 20, A, 'center', 0.84); T('M4OUT', 166, 942, 15, G); T('M5OUT', 166, 964, 15, G);
          T('MODE', 18, 1002, 16, G, 'left', 0.9); T('ECCM', 82, 1002, 16, G, 'left', 0.9); T('8.33', 150, 1002, 16, G, 'left', 0.9); this.rect(G, 2.4, 212, 989, 50, 27); T('SQL', 237, 1002, 16, G, 'center', 0.9); T('GRD', 320, 1002, 16, G, 'right', 0.9);
        }
      } else if (part === 'eng') {
        const E = engineData(d), X = [728, 806, 932, 1006], th = num(d.throttle); this.win(o(Math.round(fuelLb(d) / 100) * 100), 52, 681, 281, 761, K.led, 0.62); box(644, 806, 1020, 1024, '#030806'); this.win(o(String(Math.round(num(d.flap) * 100)).padStart(3, '0')), 550, 875, 636, 923, K.led, 0.72); if (on) {
          T('RTG', 662, 832, 18, G); T(th > 0.96 ? '1.72' : '1.58', 806, 832, 25, G, 'right'); this.line(G, 2, 830, 818, 830, 848); T('MODE', 844, 832, 18, G); T(th > 0.96 ? 'MAX' : 'MCT', 1004, 832, 25, G, 'right'); this.line(G, 2, 654, 854, 1008, 854);
          for (const [s, y] of [['EPR', 886], ['EGT', 936], ['N1', 986]]) T(s, 838, y, 17, G, 'center', 0.85); E.forEach((e, i) => { T(e.epr.toFixed(2), X[i], 886, 27, G, 'right', 0.7); T(String(Math.round(e.egt)), X[i], 936, 27, G, 'right', 0.86); T(e.n1.toFixed(1), X[i], 986, 27, G, 'right', 0.7); });
        }
      } else if (part === 'wap') {
        const [W, C, V] = alerts(d), L = (a, x0, x1, k) => { box(x0 - 5, 588, x1 + 5, 799); if (on) a.slice(0, 8).forEach((s, i) => T(s, (x0 + x1) / 2, 612 + i * 24, 18, k, 'center', Math.min(1, 190 / this.tw(s, 18)))); }; L(W, 354, 558, K.r); L(C, 569, 773, K.a); L(V, 784, 988, K.led); this.win(o(W.length ? 'WARNING' : C.length ? 'CAUTION' : 'NORMAL'), 488, 802, 636, 865, W.length ? K.r : C.length ? K.a : K.led, 0.4);
      } else if (part === 'ovhd') {
        const E = engineData(d), run = E.some((e) => e.st === 'run'), apu = d.eng?.apu, au = apu === 'on' ? 1 : apu === 'start' ? clamp(num(d.eng?.apuT) / 12, 0, 1) : 0, air = run || au > 0.9, f = fuelLb(d), W = (R, v) => R.forEach((r, i) => this.win(o(v(i)), ...r, K.led, 0.68));
        W([[90, 383, 156, 413], [90, 422, 156, 451]], (i) => (i ? Math.round(18 + au * 410) : Math.round(au * 100)));
        W([[99, 279, 159, 305], [266, 278, 326, 304], [449, 276, 509, 302], [624, 275, 684, 301]], (i) => Math.round(18 + (E[i].lit ? 38 : 0))); W([[168, 279, 234, 305], [339, 279, 404, 305], [522, 276, 587, 302], [691, 275, 756, 301]], (i) => (9.4 - i * 0.2).toFixed(1));
        W([[247, 402, 329, 428], [335, 402, 416, 428], [456, 402, 537, 428], [543, 402, 652, 428]], (i) => (E[i].lit ? 4000 - i * 10 : E[i].st === 'crank' ? 1900 : 0)); W([[217, 455, 306, 487], [321, 455, 410, 487], [452, 455, 541, 487], [554, 455, 643, 486]], (i) => (f * [0.29, 0.21, 0.21, 0.29][i] / 1000).toFixed(1));
        W([[154, 24, 211, 50], [434, 24, 491, 50]], (i) => (air ? 42 - i : 0)); W([[266, 91, 323, 117], [354, 91, 411, 117]], (i) => (air ? 52 + i * 2 : 64)); W([[208, 158, 265, 184], [313, 157, 371, 184], [414, 157, 471, 183]], (i) => (air ? [61, 63, 52][i] : 64)); W([[209, 211, 266, 237], [311, 211, 368, 237], [415, 211, 472, 237]], (i) => [70, 71, 58][i]);
      } else if (part === 'ped') {
        this.win(o('0'), 838, 6, 924, 34); this.win(o('0'), 935, 6, 1021, 34); box(822, 37, 1024, 147); if (on) { T('IRCM', 924, 72, 22, G, 'center'); T('STBY', 924, 112, 22, G, 'center'); } const n = d.flares ?? 60; this.win(o('GO'), 789, 350, 836, 367, K.led, 0.7); this.win(o(n), 844, 350, 870, 367, K.led, 0.7); this.win(o('MAN'), 895, 350, 1019, 367, K.led, 0.7); this.win(o(`FL ${n}  CH 120`), 786, 375, 1018, 392, K.led, 0.7);
      }
    } catch (e) { if (!this.warned3) { this.warned3 = 1; console.warn('C-17 readouts', part, e); } } ctx.restore();
  }
}
