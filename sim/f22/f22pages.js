// Display pages of the F-22 office (f22xpit.js), drawn like the real ones: black screens, thin vector lines, small block letters
// (vfont.js). Model: the instrument panel shown by the USAF museum: situation page with deep blue range arcs, white radar field
// and magenta steering data; attack page with the green steering circle and launch-zone bar; defence page; green stores page with
// the rear view of the weapon bays. The numbers come from the simulator (d = cockpit data of main.js, d.f22 = tactical data).
// Same interface as MfdRenderer in mfd.js: draw(ctx, w, h, page, d), osbHit(page, u, v), osbKey(page, side, slot).
import { strokeText, textW, norm } from './vfont.js';

export const F22_PAGES = {
  pmfd: ['SIT', 'ADI', 'FCS'], smfdL: ['ATK', 'ENG', 'FUEL', 'SIT'], smfdR: ['DEF', 'FCS', 'ENG', 'ADI'], smfdC: ['SMS', 'ENG', 'FUEL', 'FCS', 'CHK'], ufdL: ['ICAW', 'CNI'], ufdR: ['SFG', 'FQI'], icp: ['ICP'],
};
const K = { w: '#eef2f2', g: '#33f552', b: '#4a55ff', c: '#2fd2ea', r: '#ff3426', m: '#ff3ad8', y: '#ffe03a', dg: '#169a34', db: '#262c8a', k: '#000' };
const D2R = Math.PI / 180, NM = 1852, LB = 2.2046, PPH = 7936.6, FUEL_MAX = 8200, BINGO = 1500, RANGES = [10, 20, 40, 80, 160];
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => ((a % 360) + 360) % 360, p3 = (v) => String(Math.round(wrap(v)) % 360).padStart(3, '0');
const hhmm = (t) => { t = wrap(num(t) * 15) / 15; const H = Math.floor(t), M = Math.floor((t - H) * 60), S = Math.floor(((t - H) * 60 - M) * 60); return [H, M, S].map((x) => String(x).padStart(2, '0')).join(':'); };

// where the keys sit on the frames of the model (share of the screen)
const KEY = { T: [0.21, 0.36, 0.5, 0.645, 0.79], S: [0.27, 0.42, 0.565, 0.71, 0.855], S0: [0.24, 0.39, 0.54, 0.69, 0.84] };
// page: [side, key 0..4 from the left / from the top, label, action, boxed]
const OSB = {
  SIT: [['B', 2, 'SIT', 'next', 1], ['L', 0, 'RNG▲', 'range+'], ['L', 1, 'RNG▼', 'range-'], ['L', 2, 'MAP', 'map'], ['B', 0, 'DCLT', 'dclt']],
  ATK: [['B', 2, 'ATK', 'next', 1], ['B', 4, 'RNG▲', 'range+'], ['B', 3, 'RNG▼', 'range-']],
  DEF: [['B', 2, 'DEF', 'next', 1], ['L', 0, 'RNG▲', 'range+'], ['L', 1, 'RNG▼', 'range-']],
  SMS: [['T', 0, 'MENU', 'next']], ENG: [['B', 2, 'ENG', 'next', 1]], FUEL: [['B', 2, 'FUEL', 'next', 1]], FCS: [['B', 2, 'FCS', 'next', 1]], ADI: [['B', 2, 'ADI', 'next', 1]], CHK: [['B', 2, 'CHK', 'next', 1]],
};
// F-22 from above, right half, nose (0,-1), half span 0.72
const HALF = [[0, -1], [0.035, -0.9], [0.075, -0.76], [0.11, -0.62], [0.15, -0.5], [0.21, -0.41], [0.21, -0.1], [0.72, 0.38], [0.72, 0.53], [0.26, 0.69], [0.22, 0.71], [0.5, 0.86], [0.5, 0.94], [0.2, 0.99], [0.15, 0.98], [0.12, 1.04], [0, 1.04]];
const STAB = [[0.22, 0.71], [0.5, 0.86], [0.5, 0.94], [0.2, 0.99]], AIL = [[0.5, 0.545], [0.7, 0.48], [0.7, 0.536], [0.5, 0.602]], FLP = [[0.27, 0.6], [0.49, 0.528], [0.49, 0.605], [0.27, 0.677]];
const TANKS = [{ p: [[0.25, 0], [0.56, 0.3], [0.56, 0.5], [0.27, 0.58]], cap: 0.3, ord: 0, n: 'WING', two: 1 }, { p: [[-0.09, -0.5], [0.09, -0.5], [0.14, -0.24], [-0.14, -0.24]], cap: 0.2, ord: 1, n: 'F1' }, { p: [[-0.12, 0.28], [0.12, 0.28], [0.12, 0.66], [-0.12, 0.66]], cap: 0.25, ord: 2, n: 'A1' }, { p: [[-0.15, -0.19], [0.15, -0.19], [0.14, 0.24], [-0.14, 0.24]], cap: 0.25, ord: 3, n: 'F2' }];

export class F22Pages {
  constructor(world) { this.world = world || {}; this.ri = { SIT: 3, ATK: 2, DEF: 2 }; this.map = true; this.dclt = false; this.mfd = { smfdL: 1, smfdR: 1, smfdC: 1, pmfd: 1 }; }

  // ---------- keys ----------
  osbKey(page, side, slot) { const o = (OSB[page] || []).find((q) => q[0] === side && q[1] === slot); return o ? this._act(page, o[3]) : null; }
  osbHit(page, u, v) { // a click on the glass itself: the label nearest to it
    for (const o of OSB[page] || []) { const [side, i] = o, x = side === 'L' ? 0.06 : side === 'R' ? 0.94 : KEY.T[i], y = side === 'T' ? 0.05 : side === 'B' ? 0.95 : KEY.S[i]; if (Math.abs(u - x) < 0.08 && Math.abs(v - y) < 0.06) return this._act(page, o[3]); }
    return null;
  }
  _act(page, a) {
    if (a === 'range+' || a === 'range-') this.ri[page] = clamp((this.ri[page] ?? 2) + (a === 'range+' ? 1 : -1), 0, RANGES.length - 1); else if (a === 'map') this.map = !this.map; else if (a === 'dclt') this.dclt = !this.dclt;
    return a || null;
  }

  // ---------- drawing tools: x and y in percent of the screen, sizes in percent of its shorter side ----------
  draw(ctx, w, h, page, d) {
    this.c = ctx; this.w = w; this.h = h; this.u = Math.min(w, h) / 100; this.kx = w / 100; this.ky = h / 100; d = d || {}; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.lineCap = ctx.lineJoin = 'round';
    try { this['p' + page]?.(d); if (OSB[page]) this.keys(page); } catch (e) { ctx.restore(); ctx.save(); this.t('NO DATA', 50, 50, 5, K.y, 'center'); if (!this.warned) { this.warned = 1; console.warn('F-22 page', page, e); } }
    ctx.restore();
  }
  pen(col, lw = 0.3) { const c = this.c; c.strokeStyle = col; c.lineWidth = Math.max(1.05, lw * this.u); c.beginPath(); }
  X(x) { return x * this.kx; } Y(y) { return y * this.ky; }
  l(...p) { const c = this.c; for (let i = 0; i < p.length; i += 2) (i ? c.lineTo(p[i] * this.kx, p[i + 1] * this.ky) : c.moveTo(p[i] * this.kx, p[i + 1] * this.ky)); }
  line(col, lw, ...p) { this.pen(col, lw); this.l(...p); this.c.stroke(); }
  arc(x, y, r, a0 = 0, a1 = 360) { const c = this.c, s = (a0 - 90) * D2R; c.moveTo(this.X(x) + Math.cos(s) * r * this.u, this.Y(y) + Math.sin(s) * r * this.u); c.arc(this.X(x), this.Y(y), r * this.u, s, (a1 - 90) * D2R, a1 < a0); } // clock angles
  circle(col, lw, x, y, r, a0, a1) { this.pen(col, lw); this.arc(x, y, r, a0, a1); this.c.stroke(); }
  tx(s, x, y, h, al = 'left') { strokeText(this.c, s, this.X(x), this.Y(y), h * this.u, al); } // adds to the current path
  t(s, x, y, h, col, al = 'left', lw = 0) { this.pen(col, lw || Math.max(0.24, h * 0.095)); this.tx(s, x, y, h, al); this.c.stroke(); }
  tw(s, h) { return textW(norm(s), h) * this.u / this.kx; } // width in percent
  box(s, x, y, h, col, al = 'left', bcol = col, pad = 0.9) { const w = this.tw(s, h), x0 = al === 'left' ? x : al === 'right' ? x - w : x - w / 2, px = pad * this.u / this.kx, py = (h / 2 + pad) * this.u / this.ky; this.line(bcol, 0.26, x0 - px, y - py, x0 + w + px, y - py, x0 + w + px, y + py, x0 - px, y + py, x0 - px, y - py); this.t(s, x0, y, h, col); return w; }
  shape(pts, x, y, s, rot = 0, close = true, my = false) { // polygon around a point, size in percent, turned clockwise
    const c = this.c, a = rot * D2R, ca = Math.cos(a) * s * this.u, sa = Math.sin(a) * s * this.u, X = this.X(x), Y = this.Y(y), put = (px, py, i) => { const qx = X + px * ca - py * sa, qy = Y + px * sa + py * ca; i ? c.lineTo(qx, qy) : c.moveTo(qx, qy); };
    pts.forEach((p, i) => put(p[0], p[1], i)); if (my) for (let i = pts.length - 1; i >= 0; i--) put(-pts[i][0], pts[i][1], 1); if (close) c.closePath();
  }
  plan(x, y, s, rot = 0) { this.shape(HALF, x, y, s, rot, true, true); }
  keys(page) {
    for (const [side, i, lab, , boxed] of OSB[page]) {
      const x = side === 'L' ? 2 : side === 'R' ? 98 : KEY.T[i] * 100, y = side === 'T' ? 3.6 : side === 'B' ? 96.2 : KEY.S[i] * 100, al = side === 'L' ? 'left' : side === 'R' ? 'right' : 'center', on = (lab === 'MAP' && this.map) || (lab === 'DCLT' && this.dclt);
      if (boxed) this.box(lab, x, y, 2.9, K.w, al, K.w, 0.75); else this.t(lab, x, y, 2.7, on ? K.w : K.g, al);
    }
  }

  // ---------- symbols ----------
  own(x, y, s = 2.5) { this.c.fillStyle = '#000'; this.pen(K.w, 0.34); this.plan(x, y, s); this.c.fill(); this.c.stroke(); }
  hostile(x, y, rot, s, col = K.r) { this.c.fillStyle = col; this.c.beginPath(); this.shape([[0, -1.2], [0.24, -0.3], [1.05, 0.45], [1.05, 0.72], [0.26, 0.5], [0.24, 0.85], [0.6, 1.15], [0, 1.05]], x, y, s, rot, true, true); this.c.fill(); }
  friend(x, y, rot, s, n, col = K.c) { // ring with its number, stem along its track
    this.pen(col, 0.36); this.arc(x, y, s * 0.62); this.shape([[0, -0.62], [0, -3]], x, y, s, rot, false); this.shape([[-0.42, -1.25], [0, -0.68], [0.42, -1.25]], x, y, s, rot, false); if (n) this.tx(n, x, y, s * 0.72, 'center'); this.c.stroke();
  }
  cross(x, y, s = 1.7, col = K.w) { this.pen(col, 0.34); this.l(x - s, y, x - s * 0.35, y); this.l(x + s * 0.35, y, x + s, y); this.l(x, y - s, x, y - s * 0.35); this.l(x, y + s * 0.35, x, y + s); this.c.stroke(); }
  rose(x, y, R, hdg, o = {}) { // range ring with ticks and headings (tens of degrees), half-range ring
    const a0 = o.a0 ?? 0, a1 = o.a1 ?? 360; this.pen(K.b, 0.34); this.arc(x, y, R, a0, a1); if (o.half !== false) this.arc(x, y, R / 2, a0, a1);
    for (let a = 0; a < 360; a += 10) { const q = wrap(a - hdg), s = q > 180 ? q - 360 : q; if (a1 - a0 < 360 && (s < a0 || s > a1)) continue; const l = a % 30 ? 0.9 : 1.8, sn = Math.sin(q * D2R), cs = -Math.cos(q * D2R); this.l(x + sn * R, y + cs * R, x + sn * (R - l), y + cs * (R - l)); }
    this.c.stroke(); this.pen(K.b, 0.28);
    for (let a = 0; a < 360; a += 30) { const q = wrap(a - hdg), s = q > 180 ? q - 360 : q; if (a1 - a0 < 360 && (s < a0 + 2 || s > a1 - 2)) continue; const r = R - 4; this.tx(a % 90 ? String(a / 10).padStart(2, '0') : 'NESW'[a / 90], x + Math.sin(q * D2R) * r, y - Math.cos(q * D2R) * r, 2.5, 'center'); }
    this.c.stroke();
  }
  hbox(hdg, x, y, y1) { this.line(K.b, 0.32, x, y + 2.7, x, y1); this.box(p3(hdg), x, y, 3.5, K.w, 'center', K.b, 1); }

  // tactical layer shared by the three plan views: P(x, z) -> screen, hdg = up
  _tac(d, P, R, hdg, o = {}) {
    const f = d.f22 || {}, T = f.tac || {}, inR = (p, m = 0) => Math.hypot(p[0] - o.x, p[1] - o.y) < R + m, own = d.own || {};
    if (!o.def && T.target) { const p = P(T.target.x, T.target.z), dx = p[0] - o.x, dy = p[1] - o.y, L = Math.hypot(dx, dy) || 1, k = Math.min(1, R / L); this.line(K.m, 0.34, o.x, o.y, o.x + dx * k, o.y + dy * k); if (inR(p)) this.circle(K.m, 0.4, p[0], p[1], 1.5); }
    const used = []; if (!this.dclt) for (const ap of this.world.airports || []) { const p = P(num(ap.x), num(ap.z)); if (!inR(p, -1)) continue; const rw = ap.runways?.[0], a = num(rw?.heading) - hdg; this.pen(K.c, 0.3); this.shape([[0, -1], [0, 1]], p[0], p[1], Math.max(1.5, num(rw?.length, 2500) / 2 / NM * R / o.rng), a, false); this.arc(p[0], p[1], 1.15); if (!used.some((q) => Math.abs(q[0] - p[0]) < 10 && Math.abs(q[1] - p[1]) < 3.4)) { used.push(p); this.tx(ap.id || '', p[0] + 2, p[1] + 1.4, 2.1); } this.c.stroke(); }
    for (const s of T.flak || []) if (s.alive) { const p = P(s.x, s.z), r = Math.min(R, num(s.range, 7500) / NM * R / o.rng); if (!inR(p)) continue; this.c.setLineDash([this.u * 1.1, this.u * 0.8]); this.circle(K.y, 0.32, p[0], p[1], r); this.c.setLineDash([]); this.t('AA', p[0], p[1], 2.2, K.y, 'center'); }
    if (T.carrier) { const p = P(T.carrier.x, T.carrier.z); if (inR(p)) { this.c.fillStyle = '#000'; this.pen(K.g, 0.36); this.shape([[0, -2.1], [0.55, -1.5], [0.7, 0.5], [0.55, 1.8], [-0.55, 1.8], [-1.05, 0.2], [-0.5, -1.4]], p[0], p[1], 1.35, T.carrier.heading - hdg); this.c.fill(); this.c.stroke(); if (Math.hypot(p[0] - o.x, p[1] - o.y) > 7) this.t('CVN', p[0] + 2.6, p[1] + 1.2, 2.2, K.g); } }
    if (T.tanker) { const p = P(T.tanker.x, T.tanker.z); if (inR(p)) this.friend(p[0], p[1], T.tanker.hdg / D2R - hdg, 2.1, 'T'); }
    for (const b of f.bandits || []) { const p = P(b.x, b.z); if (!inR(p)) continue; this.hostile(p[0], p[1], b.hdg - hdg, 1.45, b.lock ? K.r : K.r); this.t(String(Math.round(b.alt / 1000)), p[0] + 2.3, p[1] + 1.9, 2.1, K.r); if (b.lock) { this.pen(K.w, 0.36); this.l(p[0] - 2.3, p[1] - 2.3, p[0] + 2.3, p[1] - 2.3, p[0] + 2.3, p[1] + 2.3, p[0] - 2.3, p[1] + 2.3, p[0] - 2.3, p[1] - 2.3); this.c.stroke(); } }
    for (const m of f.msl || []) { const p = P(m.x, m.z); if (!inR(p)) continue; if (m.own) { this.pen(K.g, 0.4); this.shape([[0, -1.1], [0.45, 0.5], [-0.45, 0.5]], p[0], p[1], 1.2, m.hdg - hdg); this.c.stroke(); } else { this.pen(K.r, 0.45); this.shape([[0, -1.3], [0.55, 0.6], [-0.55, 0.6]], p[0], p[1], 1.4, m.hdg - hdg); if (m.in) this.l(p[0], p[1], o.x, o.y); this.c.stroke(); } }
  }
  _frame(d, x, y, R, rng) { const own = d.own || {}, h = num(d.r?.heading, num(own.heading)) * D2R, ch = Math.cos(h), sh = Math.sin(h), k = R / (rng * NM), asp = this.kx / this.ky; return (px, pz) => { const dx = px - num(own.x), dz = pz - num(own.z); return [x + (dx * ch + dz * sh) * k, y + (-dx * sh + dz * ch) * k * asp]; }; }

  // ---------- SITUATION ----------
  pSIT(d) {
    const c = this.c, hdg = num(d.r?.heading, num(d.own?.heading)), rng = RANGES[this.ri.SIT], x = 50, y = 74, R = 60, P = this._frame(d, x, y, R, rng), f = d.f22 || {}, own = d.own || {}, o = { x, y, rng };
    if (this.map && this.world.mapWindow) { const mw = this.world.mapWindow(num(own.x), num(own.z)), b = mw || this.world.bounds, img = mw?.canvas; if (img && b) { const k = R * this.u / (rng * NM); c.save(); c.beginPath(); c.arc(this.X(x), this.Y(y), R * this.u, 0, 6.3); c.clip(); c.globalAlpha = 0.17; c.translate(this.X(x), this.Y(y)); c.rotate(-hdg * D2R); c.scale(k, k); c.drawImage(img, b.minX - num(own.x), b.minZ - num(own.z), b.maxX - b.minX, b.maxZ - b.minZ); c.restore(); } }
    this.rose(x, y, R, hdg); this.hbox(hdg, x, 6, y - R); this.t(String(rng), x + R * 0.6 + 2, y - R * 0.8 - 1.4, 3.6, K.w); this.t(String(rng / 2), x + R * 0.31 + 0.6, y - R * 0.4 - 1, 2.4, K.b);
    // radar field: wide close in, narrow far out
    const q = (a, r) => [x + Math.sin(a * D2R) * r, y - Math.cos(a * D2R) * r]; this.pen(K.w, 0.36); this.l(x, y, ...q(-34, R * 0.3), ...q(-22, R * 0.38), ...q(-22, R)); this.l(x, y, ...q(34, R * 0.3), ...q(22, R * 0.38), ...q(22, R)); this.arc(x, y, R, -22, 22); c.stroke();
    this._tac(d, P, R, hdg, o); this.own(x, y, 3.1); const cu = f.lock ? P(f.lock.x, f.lock.z) : [x, y - R * 0.27]; if (!f.lock) { this.cross(cu[0], cu[1]); const a = num(d.r?.altitude), h = rng * 0.27 * 6076 * Math.tan(5 * D2R); this.t(String(Math.round(Math.max(0, a + h) / 1000)), cu[0] - 3, cu[1] - 1.7, 2.4, K.w, 'right'); this.t(String(Math.round(Math.max(0, a - h) / 1000)), cu[0] - 3, cu[1] + 1.7, 2.4, K.w, 'right'); }
    const T = f.tac?.target; if (T) { const dx = T.x - num(own.x), dz = T.z - num(own.z); this.t(`${p3(Math.atan2(dx, -dz) / D2R)}/${(Math.hypot(dx, dz) / NM).toFixed(Math.hypot(dx, dz) < 18520 ? 1 : 0)} ${String(T.label || '').slice(0, 9)}`, 3, 10.5, 3, K.m); }
    if (f.lock) this.t(`${p3(f.lock.brg)}/${(f.lock.dist / NM).toFixed(1)}`, 3, 15, 3, K.w); else if (d.carrier?.brg != null) this.t(`${p3(d.carrier.brg)}/${num(d.carrier.dist).toFixed(0)}`, 3, 15, 3, K.w);
    this.t('GS', 3, 88, 2.4, K.g); this.t(String(Math.round(num(d.r?.gs))), 8.4, 88, 3.1, K.w); this.t('WND', 97, 88, 2.4, K.g, 'right'); this.t(d.wind || '---/--', 97, 92.6, 2.8, K.w, 'right'); this.t(hhmm(d.time), 97, 6, 2.9, K.g, 'right');
  }

  // ---------- ATTACK ----------
  pATK(d) {
    const hdg = num(d.r?.heading), rng = RANGES[this.ri.ATK], x = 50, y = 86, R = 70, P = this._frame(d, x, y, R, rng), f = d.f22 || {}, L = f.lock || f.seek, alt = num(d.r?.altitude);
    this.rose(x, y, R, hdg, { a0: -52, a1: 52 }); this.hbox(hdg, x, 7, y - R); this.t(`${rng} A`, 80, 27, 3.7, K.w); this.t(String(rng / 2), x + 22, 55, 2.5, K.b);
    this.circle(K.g, 0.5, x, 51, L ? 22 : 26); this.cross(x, y - 17); this._tac(d, P, R, hdg, { x, y, rng, def: true }); this.own(x, y, 2.6);
    if (L) { const a = clamp(num(L.off), -60, 60) * D2R, e = clamp(num(L.el), -45, 45), r = 22 * Math.min(1, Math.hypot(num(L.off), e) / 40), th = Math.atan2(num(L.off), e || 0.01); this.c.fillStyle = K.g; this.c.beginPath(); this.arc(x + Math.sin(th) * r, 51 - Math.cos(th) * r, 1.1); this.c.fill(); void a; }
    // altitude scale, ten thousands of feet
    const Ya = (v) => 76 - 40 * clamp(v / 50000, 0, 1); this.pen(K.g, 0.34); for (let i = 0; i <= 5; i++) { this.l(7.6, Ya(i * 1e4), 9.8, Ya(i * 1e4)); if (i) this.tx(String(i), 3.6, Ya(i * 1e4), 3); } this.c.stroke(); this.line(K.w, 0.6, 7.4, Ya(alt), 13.4, Ya(alt)); if (L) this.hostile(13.4, Ya(L.alt), 90, 1.3);
    // stores: what is left, the chosen one in a box
    const A = f.ammo || {}, sel = f.sel, row = [['ir', 'M' + num(A.ir) + 'S'], ['rdr', 'M' + num(A.rdr) + 'R'], ['gun', 'G' + num(A.gun)]]; row.forEach(([k, s], i) => (k === sel ? this.box(s, 97, 5.5 + i * 5.4, 3.3, K.w, 'right', K.w, 0.7) : this.t(s, 97, 5.5 + i * 5.4, 3.3, K.g, 'right')));
    // launch zone: furthest / nearest shot, caret = the target
    if (L) { const max = sel === 'ir' ? 7500 : 36000, min = sel === 'ir' ? 300 : 900, Y = (m) => 72 - 36 * clamp(m / (max * 1.15), 0, 1), xx = 90; this.line(K.g, 0.34, xx, 72, xx, 36); this.line(K.g, 0.34, xx - 1.5, 36, xx + 1.5, 36); this.line(K.w, 0.36, xx - 1.4, Y(max), xx + 1.4, Y(max), xx + 1.4, Y(max * 0.45), xx - 1.4, Y(max * 0.45), xx - 1.4, Y(max)); this.line(K.r, 0.45, xx + 1.4, Y(max * 0.45), xx + 1.4, Y(min), xx - 1.4, Y(min), xx - 1.4, Y(max * 0.45)); const yy = Y(L.dist); this.line(K.w, 0.5, xx - 4.4, yy - 1.3, xx - 2.1, yy, xx - 4.4, yy + 1.3); this.t((L.dist / NM).toFixed(1), xx - 5.2, yy, 2.7, K.w, 'right'); const go = L.dist < max && L.dist > min; if (go) this.t('SHOOT', x, 35.5, 4, Math.floor(num(d.simTime) * 3) % 2 ? K.g : K.w, 'center'); }
    if (L) { this.t(String(L.name || '').slice(0, 10), 3, 88, 2.8, K.r); this.t(`${(L.alt / 1000).toFixed(1)}  ${Math.round(L.kts)}`, 3, 92.4, 2.8, K.w); this.t(`VC ${Math.round(num(L.vc))}`, 97, 84, 2.8, K.w, 'right'); }
    else this.t(f.active ? 'NO TGT' : 'SAFE', 3, 90, 2.9, K.g);
  }

  // ---------- DEFENCE ----------
  pDEF(d) {
    const hdg = num(d.r?.heading), rng = RANGES[this.ri.DEF], x = 50, y = 49, R = 41, P = this._frame(d, x, y, R, rng), f = d.f22 || {}, cm = num(f.cm), inb = (f.msl || []).filter((m) => m.in);
    this.rose(x, y, R, hdg); this.t(`${rng}A`, x + 31, 15, 3.6, K.w); this.t(String(rng / 2), x + 15.5, 33, 2.4, K.b); this._tac(d, P, R, hdg, { x, y, rng, def: true }); this.own(x, y, 2.8);
    this.t('M', 74.5, 86, 2.9, K.w); this.t('CHAFF', 78, 86, 2.9, K.w); this.t(String(Math.ceil(cm / 2)), 97.5, 86, 2.9, cm > 10 ? K.w : K.y, 'right'); this.t('M', 74.5, 90.2, 2.9, K.w); this.t('FLARE', 78, 90.2, 2.9, K.w); this.t(String(Math.floor(cm / 2)), 97.5, 90.2, 2.9, cm > 10 ? K.w : K.y, 'right'); this.t('1', 74.5, 94.4, 2.9, K.w); this.t('PROG', 78, 94.4, 2.9, K.w); this.t('2', 97.5, 94.4, 2.9, K.w, 'right');
    if (inb.length) { const near = Math.min(...inb.map((m) => m.dist)); if (Math.floor(num(d.simTime) * 4) % 2) this.box('MISSILE', x, 7.5, 4.2, K.r, 'center', K.r); this.t(`${(near / NM).toFixed(1)} NM`, 3, 90, 3.2, K.r); } else this.t(`TRK ${(f.bandits || []).length}`, 3, 90, 2.9, K.g);
  }

  // ---------- STORES: rear view of the wing with the bays ----------
  pSMS(d) {
    const e = d.eng || {}, f = d.f22 || {}, A = f.ammo || { ir: d.weapons?.aim9, rdr: d.weapons?.aim120, gun: d.weapons?.gun }, sel = f.sel, G = K.g, W = K.w, cm = num(f.cm, 60), bp = clamp(num(d.bayPos), 0, 1);
    const dial = (x, lab, v, txt) => { this.pen(G, 0.36); this.arc(x, 14, 4.6, 5, 280); const a = 280 - 275 * clamp(v, 0, 1); this.shape([[0, 0.1], [0, -0.92]], x, 14, 4.6, a, false); this.shape([[-0.2, -0.62], [0, -0.95], [0.2, -0.62]], x, 14, 4.6, a, false); this.tx(txt, x - 2, 9.4, 3, 'right'); this.tx(lab, x - 6.6, 16.4, 2.8, 'right'); this.c.stroke(); };
    dial(35, 'ET', num(e.n2) / 100, String(Math.round(num(e.n2)))); dial(66, 'THRUST', num(e.thrust) / 312000, String(Math.round(num(e.thrust) / 3120)));
    this.t('OFP', 84, 4.6, 2.7, G, 'center'); this.line(G, 0.28, 73, 7.4, 97, 7.4, 97, 18.8, 73, 18.8, 73, 7.4); this.t(`PRI NAV-${e.running === false ? 'SBY' : 'HI'}`, 74.4, 10, 2.2, G); this.t(`SEC NAV-HI`, 74.4, 13.1, 2.2, G); this.t(d.warn?.length ? 'WARN' : 'NO FAULT', 74.4, 16.2, 2.2, d.warn?.length ? K.r : G);
    const nm = { ir: 'KM-2', rdr: 'OM-7', gun: '20MM' }[sel] || 'KM-2', n = num(A[sel]); this.line(W, 0.34, 24, 25, 76, 25, 76, 33.4, 24, 33.4, 24, 25); this.t(`${nm}--${!f.active ? 'SAFE' : !n ? 'EMPTY' : f.lock || f.seek || sel === 'gun' ? 'READY' : 'SEARCH'}`, 50, 29.2, 3.5, f.active && n ? G : K.y, 'center');
    // wing and body seen from behind
    this.pen(G, 0.42); for (const s of [1, -1]) this.l(50, 38, 50 + s * 13, 38.6, 50 + s * 17, 41, 50 + s * 45, 43.6, 50 + s * 45, 44.4, 50 + s * 22, 45.4, 50 + s * 19, 48, 50 + s * 21, 58, 50 + s * 16.5, 61.5); this.c.stroke();
    const gun = `GUN-${num(A.gun)}`; this.box(gun, 50, 44.2, 3, sel === 'gun' ? W : G, 'center', sel === 'gun' ? W : G); this.t('COOL', 4, 38.6, 2.8, G);
    // side bays: one round each, main bay: six
    const miss = (x, y, on, s = 1.9, lab = 'C', w = false) => { this.pen(on ? (w ? W : G) : K.dg, 0.34); this.arc(x, y, s); this.l(x, y - s, x, y - s - 1.5); if (on && w) { this.c.fillStyle = W; this.c.fill(); } this.c.stroke(); if (on) this.t(lab, x, y, s * 1.05, w ? '#000' : G, 'center', 0.3); };
    for (const s of [-1, 1]) { this.pen(bp > 0.03 && sel === 'ir' ? K.y : G, 0.36); const cx = 50 + s * 25.5, cy = 53.4; this.shape([[-3.2, -4.4], [3.2, -4.4], [3.2, 4.4], [-3.2, 4.4]], cx, cy, 1, s * -24); this.c.stroke(); miss(cx, cy + 0.4, s < 0 ? num(A.ir) >= 1 : num(A.ir) >= 2, 2, 'M', sel === 'ir' && (s < 0 ? num(A.ir) === 1 : num(A.ir) === 2)); }
    this.pen(bp > 0.03 && sel === 'rdr' ? K.y : G, 0.36); this.l(33.5, 61.5, 66.5, 61.5, 66.5, 71, 33.5, 71, 33.5, 61.5); this.l(50, 61.5, 50, 71); this.c.stroke(); for (let i = 0; i < 6; i++) miss(36.4 + i * 5 + (i > 2 ? 2.2 : 0), 67.2, i < num(A.rdr), 1.95, 'C', sel === 'rdr' && i === num(A.rdr) - 1);
    // countermeasures, doors, arming
    const bx = (x, y, w, h, col) => this.line(col, 0.3, x, y, x + w, y, x + w, y + h, x, y + h, x, y); bx(24, 78, 11, 10, W); this.t('50', 25.4, 80.8, 2.7, W); this.t(String(Math.ceil(cm / 2)), 34, 85.2, 3, W, 'right'); this.t('CHAFF', 29.5, 91, 2.5, W, 'center'); bx(64, 78, 11, 10, W); this.t('50', 65.4, 80.8, 2.7, W); this.t(String(Math.floor(cm / 2)), 74, 85.2, 3, W, 'right'); this.t('FLARE', 69.5, 91, 2.5, W, 'center');
    this.t('PROG 1', 49.5, 76, 2.5, K.y, 'center'); bx(44.5, 78.4, 10, 9.4, K.y); if (!cm) this.line(K.y, 0.3, 44.5, 78.4, 54.5, 87.8); this.line(K.y, 0.3, 46.4, 83, 49.5, 86, 52.6, 80.2);
    this.box('AUTO', 5, 79.6, 2.6, W); this.t('UNCAGE', 4, 83.4, 2.3, W); this.box('DOOR', 5, 89.6, 2.6, bp > 0.03 ? K.y : W); this.t(bp > 0.97 ? 'OPEN' : bp > 0.03 ? 'MOVE' : 'AUTO', 4, 93.4, 2.3, bp > 0.03 ? K.y : W); this.t('EXCM', 97, 80, 2.6, G, 'right'); this.t('PROG', 97, 83.4, 2.6, G, 'right'); this.box(d.weapons?.armed || f.active ? 'ARM' : 'SAFE', 96, 90.6, 2.8, f.active ? W : K.y, 'right'); this.t(f.kills ? `KILL ${f.kills}` : 'TRAIN', 97, 96.4, 2.6, G, 'right');
  }

  // ---------- ENGINE ----------
  _gauge(x, y, r, v, lo, hi, red, lab, txt, col = K.g) { // open dial like those of the stores page
    const A = (q) => 225 + 270 * clamp((q - lo) / (hi - lo), 0, 1) - 360; this.pen(K.g, 0.36); this.arc(x, y, r, -135, A(red)); for (let i = 0; i <= 6; i++) { const a = (-135 + 45 * i) * D2R; this.l(x + Math.sin(a) * r, y - Math.cos(a) * r, x + Math.sin(a) * r * 0.86, y - Math.cos(a) * r * 0.86); } this.c.stroke(); this.circle(K.r, 0.6, x, y, r, A(red), 135);
    this.pen(K.w, 0.5); this.shape([[0, 0], [0, -0.94]], x, y, r, A(v), false); this.shape([[-0.12, -0.66], [0, -0.95], [0.12, -0.66]], x, y, r, A(v), false); this.c.stroke(); this.t(txt, x, y + r * 0.62, 3.8, col, 'center'); this.t(lab, x, y + r * 1.02, 2.4, K.g, 'center');
  }
  pENG(d) {
    const e = d.eng || {}, E = e.e || [], ab = clamp(num(e.ab), 0, 1), st = ab > 0.01 ? Math.max(1, Math.ceil(ab * 5)) : 0, noz = clamp(num(e.nozzle), 0, 1), run = e.running !== false;
    [27, 73].forEach((x, i) => {
      const n = num(E[i]?.n2, num(e.n2)), on = E[i] ? E[i].state !== 'off' : run, t = num(E[i]?.ftit, num(e.ftit)); this.t(i ? 'RIGHT' : 'LEFT', x, 9.6, 3, on ? K.w : K.y, 'center'); this._gauge(x, 25, 12, n, 0, 110, 103, 'N2 PCT', n.toFixed(0), n > 103 ? K.r : K.w); this._gauge(x, 53, 12, t, 200, 1100, 960, 'EGT C', t.toFixed(0), t > 960 ? K.r : t > 900 ? K.y : K.w);
      const r = [['FF', num(e.fuelFlow) * PPH / 2, 0], ['OIL', num(E[i]?.oil, num(e.oil)), 0], ['THR', num(e.thrust) / 2000, 0]]; r.forEach(([a, v], k) => { this.t(a, x - 13, 74 + k * 4.9, 2.6, K.g); this.t(String(Math.round(v)), x + 11, 74 + k * 4.9, 3.2, a === 'OIL' && v < 15 && on ? K.y : K.w, 'right'); });
      this.t('NOZ', x - 13, 88.7, 2.6, K.g); this.line(K.g, 0.3, x - 4, 87.4, x + 11, 87.4, x + 11, 90, x - 4, 90, x - 4, 87.4); this.c.fillStyle = K.g; this.c.fillRect(this.X(x - 4), this.Y(87.4), this.X(15 * noz), this.Y(2.6));
    });
    this.t('AB', 50, 40, 2.8, K.g, 'center'); for (let i = 0; i < 5; i++) { const y = 62 - i * 4; if (i < st) { this.c.fillStyle = K.y; this.c.fillRect(this.X(47), this.Y(y - 1.3), this.X(6), this.Y(2.6)); } this.line(i < st ? K.y : K.dg, 0.28, 47, y - 1.3, 53, y - 1.3, 53, y + 1.3, 47, y + 1.3, 47, y - 1.3); }
    this.t('THROTTLE', 50, 72, 2.3, K.g, 'center'); this.t(`${Math.round(num(d.throttle) * 100)}`, 50, 76.4, 3.4, st ? K.y : K.w, 'center'); if (e.jfs || e.apu === 'on' || e.apu === 'start') this.t('APU', 50, 82, 2.8, K.w, 'center'); if (!run) this.box('ENG OFF', 50, 24, 3, K.y, 'center');
  }

  // ---------- FUEL ----------
  pFUEL(d) {
    const e = d.eng || {}, kg = clamp(num(e.fuel), 0, FUEL_MAX), lb = kg * LB, pph = num(e.fuelFlow) * PPH, low = lb < BINGO, x = 42, y = 51, S = 32; let rem = kg / FUEL_MAX; const q = {}; for (let o = 3; o >= 0; o--) { const t = TANKS.find((k) => k.ord === o); q[o] = clamp(rem / t.cap, 0, 1); rem = Math.max(0, rem - t.cap); }
    this.pen(K.g, 0.34); this.plan(x, y, S); this.c.stroke(); for (const t of TANKS) for (const s of t.two ? [1, -1] : [1]) { const v = q[t.ord], p = t.p.map(([a, b]) => [a * s, b]); let y0 = 9, y1 = -9; for (const k of t.p) { y0 = Math.min(y0, k[1]); y1 = Math.max(y1, k[1]); } const c = this.c; c.save(); c.beginPath(); this.shape(p, x, y, S); c.clip(); c.fillStyle = v < 0.15 ? 'rgba(255,224,58,.35)' : 'rgba(51,245,82,.24)'; c.fillRect(0, this.Y(y) + (y1 - (y1 - y0) * v) * S * this.u, this.w, (y1 - y0) * v * S * this.u + 1); c.restore(); this.pen(K.g, 0.3); this.shape(p, x, y, S); c.stroke(); const cx = p.reduce((a, b) => a + b[0], 0) / p.length, cy = p.reduce((a, b) => a + b[1], 0) / p.length; this.t(String(Math.round(v * t.cap / (t.two ? 2 : 1) * FUEL_MAX * LB / 100)), x + cx * S, y + cy * S, 2.5, K.w, 'center'); }
    this.t('TOTAL', 97, 24, 2.6, K.g, 'right'); this.t(String(Math.round(lb / 10) * 10), 97, 29.6, 5, low ? K.r : K.w, 'right'); this.t('BINGO', 97, 40, 2.6, K.g, 'right'); this.t(String(BINGO), 97, 44.4, 3.4, K.y, 'right'); this.t('FF PPH', 97, 54, 2.6, K.g, 'right'); this.t(String(Math.round(pph / 10) * 10), 97, 58.4, 3.4, K.w, 'right'); this.t('ENDUR', 97, 68, 2.6, K.g, 'right'); const mi = pph > 1 ? lb / pph * 60 : 0; this.t(pph > 1 ? `${Math.floor(mi / 60)}:${String(Math.floor(mi % 60)).padStart(2, '0')}` : '-:--', 97, 72.4, 3.4, mi && mi < 10 ? K.y : K.w, 'right'); this.t('X100 LB', 4, 94, 2.4, K.g); if (low) this.box('BINGO', 42, 90, 4, K.r, 'center');
  }

  // ---------- FLIGHT CONTROLS ----------
  pFCS(d) {
    const s = d.surf || {}, f = d.fcs || {}, el = clamp(num(s.elevator), -1, 1), ai = clamp(num(s.aileron), -1, 1), ru = clamp(num(s.rudder), -1, 1), fl = clamp(num(d.flap), 0, 1), sb = clamp(num(d.sb), 0, 1), x = 50, y = 42, S = 29;
    const V = { AIL: [ai * 25 - sb * 25, -ai * 25 - sb * 25], FLP: [fl * 25 + ai * 15 + sb * 15, fl * 25 - ai * 15 + sb * 15], STB: [-el * 25 + ai * 8, -el * 25 - ai * 8], RUD: [ru * 30 - sb * 25, ru * 30 + sb * 25] };
    for (const [n, p] of [['STB', STAB], ['FLP', FLP], ['AIL', AIL]]) for (let i = 0; i < 2; i++) { this.c.beginPath(); this.shape(p.map(([a, b]) => [i ? a : -a, b]), x, y, S); this.c.fillStyle = `rgba(51,245,82,${0.12 + 0.6 * Math.min(1, Math.abs(V[n][i]) / 25)})`; this.c.fill(); this.c.strokeStyle = K.g; this.c.lineWidth = Math.max(1, 0.28 * this.u); this.c.stroke(); }
    this.pen(K.w, 0.34); this.plan(x, y, S); this.c.stroke(); const lab = (v, a, b) => `${Math.abs(v).toFixed(0)}${Math.abs(v) < 0.5 ? '' : v > 0 ? a : b}`;
    [['AIL', 31], ['FLP', 47], ['STB', 63]].forEach(([n, yy]) => [0, 1].forEach((i) => { const xx = i ? 88 : 12, py = yy + clamp(V[n][i] / 30, -1, 1) * 5; this.pen(K.g, 0.3); this.l(xx, yy - 5, xx, yy + 5); for (const k of [-5, 0, 5]) this.l(xx - 1, yy + k, xx + 1, yy + k); this.c.stroke(); this.line(K.w, 0.6, xx + (i ? -4 : 4), py - 1.2, xx + (i ? -1.4 : 1.4), py, xx + (i ? -4 : 4), py + 1.2); this.t(n, i ? 91 : 9, yy - 2.4, 2.3, K.g, i ? 'left' : 'right'); this.t(lab(V[n][i], 'D', 'U'), i ? 91 : 9, yy + 2, 2.8, K.w, i ? 'left' : 'right'); }));
    this.t('RUD', x, 76, 2.4, K.g, 'center'); this.t(lab(V.RUD[0], 'R', 'L'), x - 6, 76, 2.8, K.w, 'right'); this.t(lab(V.RUD[1], 'R', 'L'), x + 6, 76, 2.8, K.w);
    const g = num(f.nzF, 1), a = num(f.alpha), tv = num(f.tvc) / D2R, row = [['G', g.toFixed(1), g > 9 || g < -3 ? K.r : K.w], ['MAX', num(d.maxG, g).toFixed(1), K.w], ['AOA', a.toFixed(1), a > 26 ? K.y : K.w], ['TVC', `${tv >= 0 ? '+' : ''}${tv.toFixed(0)}`, K.w]]; row.forEach(([l, v, c], i) => { this.t(l, 14 + i * 24, 86, 2.5, K.g, 'center'); this.t(v, 14 + i * 24, 91, 3.8, c, 'center'); }); if (f.limiting) this.box('LIMIT', x, 9, 3, K.y, 'center');
  }

  // ---------- ATTITUDE ----------
  _att(x0, y0, w, h, r, ppd, sz) { // window with sky and ground; ppd = percent of height per degree
    const c = this.c, cx = this.X(x0 + w / 2), cy = this.Y(y0 + h / 2), k = ppd * this.ky, B = 4000, pi = num(r.pitch), bk = num(r.bank); c.save(); c.beginPath(); c.rect(this.X(x0), this.Y(y0), this.X(w), this.Y(h)); c.clip(); c.translate(cx, cy); c.rotate(-bk * D2R); c.translate(0, pi * k); c.fillStyle = '#1b5fae'; c.fillRect(-B, -B, 2 * B, B); c.fillStyle = '#5b3a1c'; c.fillRect(-B, 0, 2 * B, B);
    c.strokeStyle = K.w; c.lineWidth = Math.max(1.1, 0.34 * this.u); c.beginPath(); c.moveTo(-B, 0); c.lineTo(B, 0); for (let p = Math.ceil((pi - 35) / 5) * 5; p <= pi + 35; p += 5) { if (!p || Math.abs(p) > 90) continue; const L = (p % 10 ? 4 : 9) * this.u; c.moveTo(-L, -p * k); c.lineTo(L, -p * k); if (p % 10 === 0) { strokeText(c, Math.abs(p), L + this.u, -p * k, sz * this.u); strokeText(c, Math.abs(p), -L - this.u, -p * k, sz * this.u, 'right'); } } c.stroke(); c.restore();
    const R = h * 0.42 * this.ky / this.u, X = x0 + w / 2, Y = y0 + h / 2; this.pen(K.w, 0.34); for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) this.shape([[0, -R], [0, -R - (a % 30 ? 1.3 : 2.4)]], X, Y, 1, a, false); this.c.stroke(); this.c.fillStyle = K.w; this.c.beginPath(); this.shape([[0, -R + 0.2], [1.3, -R + 2.6], [-1.3, -R + 2.6]], X, Y, 1, -bk); this.c.fill();
    this.line('#000', 1.5, X - 13, Y, X - 5, Y, X - 5, Y + 2.2); this.line('#000', 1.5, X + 13, Y, X + 5, Y, X + 5, Y + 2.2); this.line(K.y, 0.8, X - 13, Y, X - 5, Y, X - 5, Y + 2.2); this.line(K.y, 0.8, X + 13, Y, X + 5, Y, X + 5, Y + 2.2); this.circle(K.y, 0.8, X, Y, 0.5);
  }
  pADI(d) {
    const r = d.r || {}; this._att(20, 14, 60, 62, r, 1.05, 2.6); this.t('CAS', 9, 38, 2.4, K.g, 'center'); this.box(String(Math.round(num(d.cas))), 9.5, 45, 3.8, K.w, 'center'); this.t(`M${num(r.mach).toFixed(2)}`, 9.5, 53, 2.9, K.w, 'center'); this.t('ALT', 90, 38, 2.4, K.g, 'center'); this.box(String(Math.round(num(r.altitude) / 10) * 10), 98.3, 45, 3.6, K.w, 'right'); this.t(String(Math.round(num(r.vsi) / 10) * 10), 98.3, 53, 2.9, K.w, 'right');
    const h = num(r.heading); this.pen(K.w, 0.34); this.l(20, 88, 80, 88); for (let a = Math.ceil((h - 28) / 5) * 5; a <= h + 28; a += 5) { const x = 50 + (a - h) * 1.05; this.l(x, 88, x, a % 10 ? 86.7 : 85.6); if (a % 10 === 0 && Math.abs(x - 50) > 7) this.tx(String((((a / 10) % 36) + 36) % 36).padStart(2, '0'), x, 82.6, 2.7, 'center'); } this.c.stroke(); this.box(p3(h), 50, 82.6, 3.4, K.w, 'center'); this.t(`G ${num(d.fcs?.nzF, 1).toFixed(1)}`, 4, 92, 2.9, K.w); this.t(`α ${num(d.fcs?.alpha).toFixed(1)}`, 96, 92, 2.9, K.w, 'right');
  }

  // ---------- CHECKLIST ----------
  pCHK(d) {
    const f = d.fcs || {}, gear = num(d.gear), hook = num(d.hook), aoa = num(f.alpha), cat = String(d.cat || ''), cv = d.carrier || {}, B = (b) => (b ? 1 : 0);
    const L = [['BEFORE TAKEOFF', [['CANOPY', 'CLOSED', B(num(d.canopy) < 0.02)], ['ENGINES', 'RUN', B(d.eng?.running)], ['PARK BRK', 'OFF', B(!d.parking)], ['FUEL', 'ABOVE BINGO', B(num(d.eng?.fuel) * LB > BINGO)], ['THROTTLE', 'MIL', B(num(d.throttle) >= 0.77)], ['CATAPULT', cat || '--', B(/HOLD|TENS|READY/i.test(cat))]]], ['LANDING', [['GEAR', '3 GREEN', B(gear > 0.99)], ['HOOK', 'DOWN', B(hook > 0.95)], ['SPD BRK', 'IN', B(num(d.sb) < 0.05)], ['AOA', '13 +-2', B(gear > 0.99 && Math.abs(aoa - 13) <= 2)], ['BALL', cv.ball != null ? 'CALL' : '--', B(cv.ball != null)]]]]; let y = 12;
    for (const [n, it] of L) { this.t(n, 8, y, 3, K.w); this.line(K.dg, 0.3, 8, y + 3, 92, y + 3); y += 7; for (const [a, b, ok] of it) { this.line(ok ? K.g : K.dg, 0.32, 9, y - 1.4, 11.8, y - 1.4, 11.8, y + 1.4, 9, y + 1.4, 9, y - 1.4); if (ok) this.line(K.g, 0.5, 9.4, y, 10.3, y + 1, 12.4, y - 2.2); this.t(a, 15, y, 2.9, ok ? K.g : K.w); this.t(b, 92, y, 2.9, ok ? K.g : K.w, 'right'); y += 5.6; } y += 5; }
  }

  // ---------- UP-FRONT DISPLAYS (4:3, sizes in percent of the height) ----------
  pICAW(d) { // warnings / cautions / advisories on the left, radios and modes on the right
    const f = d.f22 || {}, RED = /PULL UP|FIRE|ENGINE|OVERSPEED|OVSPD|STALL/, W = (d.warn || []).filter((q) => typeof q === 'string' && q), it = [...W.filter((q) => RED.test(q)).map((q) => [q, K.r]), ...W.filter((q) => !RED.test(q)).map((q) => [q, K.y])], ad = [];
    if (num(d.canopy) > 0.02) ad.push('CANOPY OPEN'); if (d.parking) ad.push('PARK BRAKE'); if (num(d.gear) > 0.99) ad.push('GEAR DOWN'); if (num(d.hook) > 0.9) ad.push('HOOK DOWN'); if (num(d.bayPos) > 0.05) ad.push('BAY OPEN'); if (num(d.sb) > 0.1) ad.push('SPEEDBRAKE'); if (d.wire) ad.push(`WIRE ${d.wire}`); if (d.eng?.jfs) ad.push('APU RUN'); if (d.cat) ad.push(String(d.cat).split(' ').slice(-1)[0]); for (const a of ad) it.push([a, K.g]);
    const h = 7.4, fl = Math.floor(num(d.simTime) * 2.5) % 2; if (!it.length) this.t('NO ICAW', 4, 21, h, K.g); it.slice(0, 8).forEach(([s, c], i) => { if (c === K.r && fl) return; this.t(s, 4, 21 + i * 10.4, h, c); }); // (a lamp hangs in front of the top edge)
    const R = (s, i, c = K.g) => this.t(s, 97, 21 + i * 10.4, h * 0.92, c, 'right'), A = f.ap || {}; R(d.eng?.apu === 'on' || d.eng?.jfs ? 'APU ON' : 'APU OFF', 0); R('1 251.300', 1); R('2 127.800', 2); R(A.on ? `A/P ${A.alt}` : 'A/P OFF', 3, A.on ? K.w : K.g); R(A.at ? `A/T ${A.spd}` : 'A/T OFF', 4, A.at ? K.w : K.g); R('TCN 44X', 5); R('4-M 4521', 6); R(hhmm(d.time).slice(0, 5) + 'L', 7);
  }
  pCNI(d) { const cv = d.carrier || {}, h = 7.4, L = (a, b, i, c = K.w) => { this.t(a, 4, 11 + i * 12.6, h, K.g); this.t(b, 97, 11 + i * 12.6, h, c, 'right'); }; L('COM1', '251.300', 0); L('COM2', '127.800', 1); L('TACAN', '44X', 2); L('CVN', cv.brg != null ? `${p3(cv.brg)}/${num(cv.dist).toFixed(1)}` : '---/--', 3, K.m); L('ICLS', cv.icls ? 'CH07 ON' : 'CH07', 4, cv.icls ? K.w : K.g); L('IFF', 'M4 4521', 5); L('WIND', d.wind || '---/--', 6); }
  pSFG(d) { // standby flight group: attitude, speed, altitude, heading, fuel
    const r = d.r || {}, lb = num(d.eng?.fuel) * LB; this._att(27, 3, 46, 74, r, 1.25, 4.6); this.t('KT', 13, 12, 5, K.g, 'center'); this.t(String(Math.round(num(d.cas))), 13, 24, 9, K.w, 'center'); this.t(`M${num(r.mach).toFixed(2)}`, 13, 38, 6, K.w, 'center'); this.t(`G ${num(d.fcs?.nzF, 1).toFixed(1)}`, 13, 50, 6, K.w, 'center'); this.t('FT', 87, 12, 5, K.g, 'center'); this.t(String(Math.round(num(r.altitude) / 10) * 10), 98, 24, 6.8, K.w, 'right'); this.t('VS', 87, 38, 5, K.g, 'center'); this.t(String(Math.round(num(r.vsi) / 50) * 50), 87, 49, 6.4, K.w, 'center');
    this.t(p3(num(r.heading)), 50, 88, 9, K.w, 'center'); this.t('HDG', 34, 88, 4.6, K.g, 'center'); this.t('FUEL', 4, 83, 4.6, K.g); this.t((lb / 1000).toFixed(1), 4, 92.5, 7, lb < BINGO ? K.r : K.w); this.t('L', 72, 84, 5, K.g); this.t('R', 72, 94, 5, K.g); const E = d.eng?.e || []; [0, 1].forEach((i) => this.t(`${Math.round(num(E[i]?.n2, num(d.eng?.n2)))}%`, 97, 84 + i * 10, 6, K.w, 'right'));
  }
  pFQI(d) { const lb = num(d.eng?.fuel) * LB, f = clamp(lb / (FUEL_MAX * LB), 0, 1); this.t('FUEL QUANTITY', 50, 12, 6, K.g, 'center'); this.t(String(Math.round(lb / 10) * 10), 50, 34, 16, lb < BINGO ? K.r : K.w, 'center'); this.t('LB', 86, 38, 6, K.g, 'center'); this.line(K.g, 0.7, 10, 56, 90, 56, 90, 68, 10, 68, 10, 56); this.c.fillStyle = lb < BINGO ? K.r : K.g; this.c.fillRect(this.X(10.6), this.Y(57), this.X(78.8 * f), this.Y(10)); const x = 10 + 80 * BINGO / (FUEL_MAX * LB); this.line(K.y, 0.9, x, 53, x, 71); this.t(`BINGO ${BINGO}`, 10, 80, 6, K.y); this.t(`FF ${Math.round(num(d.eng?.fuelFlow) * PPH / 10) * 10}`, 90, 80, 6, K.w, 'right'); }

  // ---------- CONTROL PANEL: six windows, one row of the picture each: 1 = scratch pad over the keys, 0 and 2..5 = right column ----------
  pICP(d) {
    const c = this.c, I = d.icp || {}, f = d.f22 || {}, A = f.ap || {}, m = I.mode || 'STPT', T = f.tac?.target, own = d.own || {}, cv = d.carrier || {}; c.fillStyle = '#0a2410'; c.fillRect(0, 0, this.w, this.h); const g = '#7dff8c';
    const dx = T ? T.x - num(own.x) : 0, dz = T ? T.z - num(own.z) : 0, di = Math.hypot(dx, dz) / NM, gs = num(d.r?.gs), P = {
      COM1: ['COM1 251.300', 'GUARD 243.0', 'SQL ON', 'PWR HI', 'KY CLEAR'], COM2: ['COM2 127.800', 'GUARD 121.5', 'SQL ON', 'PWR HI', 'KY CLEAR'], NAV: ['TCN 44X T/R', `BRG ${cv.brg != null ? p3(cv.brg) : '---'}`, `DME ${num(cv.dist).toFixed(1)}`, `ICLS ${cv.icls ? 'ON' : '07'}`, 'NAV GPS/INS'],
      STPT: [String(T?.label || 'NO STPT').slice(0, 12), `BRG ${T ? p3(Math.atan2(dx, -dz) / D2R) : '---'}`, `RNG ${T ? di.toFixed(1) : '--.-'}`, `TTG ${T && gs > 50 ? hhmm(di / gs).slice(3) : '--:--'}`, `WND ${d.wind || '---/--'}`], IFF: ['M1 21', 'M2 4312', 'M3 4521', 'M4 AUTO', 'M5 ON'], ALT: [`BARO ${Math.round(num(d.r?.altitude) / 10) * 10}`, `A/P ${A.on ? A.alt : 'OFF'}`, 'LOW 500', 'QNH 29.92', `VS ${Math.round(num(d.r?.vsi) / 10) * 10}`],
      HUD: ['HUD NORMAL', 'BRT AUTO', 'LADDER 5', 'DIALS ON', 'DCLT OFF'], OTHR: [`TIME ${hhmm(d.time)}`, `BINGO ${BINGO}`, `GW ${Math.round(num(d.gw) * LB / 100) / 10}K`, `MAX G ${num(d.maxG, 1).toFixed(1)}`, 'OFP 2022'], DVR: ['REC STBY', 'HUD ON', 'PMFD ON', 'TIME 1:58', 'EVENT 0'], MRK: ['MARK 1', `X ${(num(own.x) / 1000).toFixed(1)}`, `Z ${(num(own.z) / 1000).toFixed(1)}`, `ALT ${Math.round(num(d.r?.altitude) / 100) * 100}`, hhmm(d.time)] };
    const R = P[m] || P.STPT, rows = [R[0], I.pad ? `${I.pad}_` : m, ...R.slice(1)]; c.strokeStyle = g; c.lineWidth = Math.max(1.4, this.h / 6 * 0.055); c.beginPath(); rows.forEach((s, i) => { const h = this.h / 6 * 0.5, y = this.h / 6 * (i + 0.52), w = textW(norm(s), h), k = Math.min(1, this.w * 0.93 / w); strokeText(c, s, this.w * 0.035, y, h, 'left', k); }); c.stroke();
  }
}
