// F-22A glass-cockpit display pages (2D canvas vector symbology). No dependencies.
// MfdRenderer.draw(ctx, w, h, page, d) paints one page full-canvas; osbHit(page, u, v) maps a click to an action.

export const PAGES = { pmfd: ['TSD', 'FCS', 'ENG'], smfdL: ['ENG', 'FUEL', 'TSD'], smfdR: ['FCS', 'ADI', 'SMS'], smfdC: ['SMS', 'CHK', 'FUEL'], isfd: ['ISFD'], ufdL: ['CNI'], ufdR: ['ICAWS'] };

const FONT = 'Consolas, "Lucida Console", "DejaVu Sans Mono", monospace';
const K = { w: '#eef2f3', c: '#5fb8ff', g: '#56f07c', y: '#ffc634', r: '#ff3d33', m: '#ff52dc', dim: '#3f6fb8', faint: '#1a2a44', sky: '#2c5f8c', gnd: '#6a4a2c' };
const D2R = Math.PI / 180;
const RANGES = [10, 20, 40, 80];
const LB = 2.2046, PPH = 7936.6, BINGO = 1500, FUEL_MAX = 8200;

const num = (v, def = 0) => (typeof v === 'number' && isFinite(v) ? v : def);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => ((a % 360) + 360) % 360;
const p3 = (v) => String(Math.round(wrap(v)) % 360).padStart(3, '0');
const grp = (v) => { const s = String(Math.round(Math.abs(v))); return (v < 0 ? '-' : '') + (s.length > 3 ? s.slice(0, -3) + ' ' + s.slice(-3) : s); };
const hhmm = (t, sec) => { t = wrap(num(t) * 15) / 15; const H = Math.floor(t), M = Math.floor((t - H) * 60), S = Math.floor(((t - H) * 60 - M) * 60); return `${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}${sec ? ':' + String(S).padStart(2, '0') : ''}`; };

// F-22 planform, right half, normalised: nose (0,-1), tail ~ +1, half span 0.72
const HALF = [[0, -1], [0.035, -0.9], [0.075, -0.76], [0.11, -0.62], [0.15, -0.5], [0.21, -0.41], [0.21, -0.1], [0.72, 0.38], [0.72, 0.53], [0.26, 0.69], [0.22, 0.71], [0.5, 0.86], [0.5, 0.94], [0.2, 0.99], [0.15, 0.98], [0.12, 1.04], [0, 1.04]];
const STAB = [[0.22, 0.71], [0.5, 0.86], [0.5, 0.94], [0.2, 0.99]];
const AIL = [[0.5, 0.545], [0.7, 0.48], [0.7, 0.536], [0.5, 0.602]];
const FLP = [[0.27, 0.6], [0.49, 0.528], [0.49, 0.605], [0.27, 0.677]];
const FIN = [[0.2, 0.36], [0.31, 0.56], [0.33, 0.78], [0.22, 0.75]];
const RUD_HINGE = [0.285, 0.765];
const TANKS = [ // [poly, capacity share, drain order]
  { p: [[0.25, 0.0], [0.56, 0.3], [0.56, 0.5], [0.27, 0.58]], cap: 0.15, ord: 0, side: 1 },
  { p: [[0.25, 0.0], [0.56, 0.3], [0.56, 0.5], [0.27, 0.58]], cap: 0.15, ord: 0, side: -1 },
  { p: [[-0.09, -0.5], [0.09, -0.5], [0.14, -0.24], [-0.14, -0.24]], cap: 0.2, ord: 1, side: 1 },
  { p: [[-0.12, 0.28], [0.12, 0.28], [0.12, 0.66], [-0.12, 0.66]], cap: 0.25, ord: 2, side: 1 },
  { p: [[-0.15, -0.19], [0.15, -0.19], [0.14, 0.24], [-0.14, 0.24]], cap: 0.25, ord: 3, side: 1 }
];

// OSB slots: top/bottom along x, left/right along y (corners kept free for data blocks)
const SLOT = [0.24, 0.37, 0.5, 0.63, 0.76];
const OSB = {
  TSD: [['T', 2, 'TSD', 'next', 1], ['L', 0, 'RNG▲', 'range+'], ['L', 1, '#RNG'], ['L', 2, 'RNG▼', 'range-'], ['R', 0, 'HDG\nUP', null, 1], ['R', 4, 'DCLT'], ['B', 0, 'MAP', null, 1], ['B', 4, 'SYM']],
  ENG: [['T', 2, 'ENG', 'next', 1], ['B', 0, 'PROP'], ['B', 4, 'TEST']],
  FUEL: [['T', 2, 'FUEL', 'next', 1], ['L', 4, 'BNGO\nSET'], ['B', 4, 'DUMP']],
  FCS: [['T', 2, 'FCS', 'next', 1], ['B', 0, 'RST'], ['B', 4, 'BIT']],
  ADI: [['T', 2, 'ADI', 'next', 1], ['B', 4, 'BARO']],
  SMS: [['T', 2, 'SMS', 'next', 1], ['B', 1, 'A/A', null, 1], ['B', 3, 'A/G'], ['L', 0, 'AMRM'], ['L', 1, 'SRM'], ['L', 2, 'GUN']],
  CHK: [['T', 2, 'CHK', 'next', 1], ['L', 0, 'LDG', null, 1], ['L', 1, 'LNCH', null, 1], ['B', 4, 'RST']]
};
const osbPos = (side, i) => side === 'T' ? [SLOT[i], 0.045] : side === 'B' ? [SLOT[i], 0.955] : side === 'L' ? [0.012, SLOT[i]] : [0.988, SLOT[i]];

export class MfdRenderer {
  constructor(world) {
    this.world = world || {};
    this.rangeIdx = 2;
    this._map = null; this._mapTry = -1e9;
  }

  osbHit(page, u, v) {
    for (const o of OSB[page] || []) {
      if (!o[3]) continue;
      const [x, y] = osbPos(o[0], o[1]);
      const cx = o[0] === 'L' ? 0.05 : o[0] === 'R' ? 0.95 : x;
      if (Math.abs(u - cx) < 0.075 && Math.abs(v - y) < 0.06) {
        if (o[3] === 'range+') this.rangeIdx = Math.min(RANGES.length - 1, this.rangeIdx + 1);
        if (o[3] === 'range-') this.rangeIdx = Math.max(0, this.rangeIdx - 1);
        return o[3];
      }
    }
    return null;
  }

  // a key on the frame of the display: side T R B L, slot 0..4 from the left / from the top
  osbKey(page, side, slot) {
    const o = (OSB[page] || []).find((q) => q[0] === side && q[1] === slot); if (!o?.[3]) return null; const [x, y] = osbPos(side, slot);
    return this.osbHit(page, side === 'L' ? 0.05 : side === 'R' ? 0.95 : x, y);
  }

  get range() { return RANGES[this.rangeIdx]; }

  draw(ctx, w, h, page, d) {
    this.c = ctx; this.w = w; this.h = h; this.u = Math.min(w, h) / 100; this._f = '';
    d = d || {};
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    try {
      const fn = this['p' + page];
      if (fn) fn.call(this, d); else this.t(String(page), w / 2, h / 2, 6, K.y);
      if (OSB[page]) this.osbs(page);
    } catch (e) {
      ctx.restore(); ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this._f = '';
      this.t('PAGE FAIL', w / 2, h / 2, 6, K.r);
      if (!this._warned) { this._warned = 1; console.warn('mfd', page, e); }
    }
    ctx.restore();
  }

  // ---------- primitives ----------
  font(sz) { const f = `600 ${Math.max(6, Math.round(sz * this.u))}px ${FONT}`; if (f !== this._f) { this.c.font = f; this._f = f; } }
  t(s, x, y, sz, col, al = 'center', bl = 'middle') {
    const c = this.c; this.font(sz); c.fillStyle = col; c.textAlign = al; c.textBaseline = bl; c.fillText(s, x, y);
  }
  // text in a box; returns box width
  tb(s, x, y, sz, col, al = 'center', fill = null, bcol = null) {
    const c = this.c; this.font(sz);
    const tw = c.measureText(s).width, ph = sz * this.u * 0.62, pw = sz * this.u * 0.3;
    const x0 = al === 'center' ? x - tw / 2 : al === 'right' ? x - tw : x;
    if (fill) { c.fillStyle = fill; c.fillRect(x0 - pw, y - ph, tw + pw * 2, ph * 2); }
    c.strokeStyle = bcol || col; c.lineWidth = Math.max(1, this.u * 0.25);
    c.strokeRect(x0 - pw, y - ph, tw + pw * 2, ph * 2);
    this.t(s, x0, y + this.u * 0.05 * sz, sz, col, 'left');
    return tw + pw * 2;
  }
  ln(x1, y1, x2, y2, col, lw = 0.3) { const c = this.c; c.strokeStyle = col; c.lineWidth = Math.max(1, lw * this.u * 0.8); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  lw(v) { this.c.lineWidth = Math.max(1, v * this.u * 0.8); } // thin strokes: the real displays draw ~1 px vectors
  // label (small, cyan) over value (bigger)
  lv(label, val, x, y, al = 'left', vcol = K.g, vs = 4.8) {
    this.t(label, x, y, 3.2, K.c, al);
    this.t(val, x, y + this.u * 4.8, vs, vcol, al);
  }
  check(x, y, s, col) {
    const c = this.c; c.strokeStyle = col; this.lw(0.55); c.beginPath();
    c.moveTo(x - s * 0.5, y); c.lineTo(x - s * 0.12, y + s * 0.4); c.lineTo(x + s * 0.55, y - s * 0.5); c.stroke();
  }

  osbs(page) {
    const { w, h, u } = this, c = this.c;
    // button position ticks at the bezel edge
    c.strokeStyle = K.dim; this.lw(0.35); c.beginPath();
    for (const s of SLOT) {
      c.moveTo(s * w, 0); c.lineTo(s * w, u * 1.2); c.moveTo(s * w, h); c.lineTo(s * w, h - u * 1.2);
      c.moveTo(0, s * h); c.lineTo(u * 1.2, s * h); c.moveTo(w, s * h); c.lineTo(w - u * 1.2, s * h);
    }
    c.stroke();
    for (const [side, i, lab0, act, boxed] of OSB[page]) {
      const lab = lab0 === '#RNG' ? String(this.range) : lab0;
      const [x, y] = osbPos(side, i);
      const lines = lab.split('\n'), sz = 3.1, lh = sz * u * 1.05;
      const al = side === 'L' ? 'left' : side === 'R' ? 'right' : 'center';
      const px = side === 'L' ? u * 2.2 : side === 'R' ? w - u * 2.2 : x * w;
      const ox = boxed ? (al === 'left' ? u * 0.6 : al === 'right' ? -u * 0.6 : 0) : 0;
      if (boxed && lines.length === 1) { this.tb(lab, px + ox, y * h, sz, K.w, al); continue; }
      let mw = 0;
      lines.forEach((s, k) => {
        const py = y * h + (k - (lines.length - 1) / 2) * lh;
        this.t(s, px + ox, py, sz, lab0 === '#RNG' ? K.g : K.w, al);
        mw = Math.max(mw, c.measureText(s).width);
      });
      if (boxed) {
        const bx = al === 'left' ? px + ox : al === 'right' ? px + ox - mw : px - mw / 2, bh = lh * lines.length + u * 0.6;
        c.strokeStyle = K.w; this.lw(0.25); c.strokeRect(bx - u * 0.9, y * h - bh / 2, mw + u * 1.8, bh);
      }
    }
  }

  plan(cx, cy, L) { // F-22 outline path
    const c = this.c; c.beginPath();
    HALF.forEach(([x, y], i) => (i ? c.lineTo(cx + x * L, cy + y * L) : c.moveTo(cx + x * L, cy + y * L)));
    for (let i = HALF.length - 1; i >= 0; i--) c.lineTo(cx - HALF[i][0] * L, cy + HALF[i][1] * L);
    c.closePath();
  }
  poly(pts, cx, cy, L, side = 1) {
    const c = this.c; c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(cx + x * L * side, cy + y * L) : c.moveTo(cx + x * L * side, cy + y * L)));
    c.closePath();
  }
  fins(cx, cy, L, col) {
    const c = this.c; c.strokeStyle = col; this.lw(0.3);
    for (const s of [1, -1]) { this.poly(FIN, cx, cy, L, s); c.stroke(); }
  }

  mapImg() {
    if (this._map) return this._map;
    const now = performance.now();
    if (now - this._mapTry < 2000 || typeof this.world.mapCanvas !== 'function') return null;
    this._mapTry = now;
    const src = this.world.mapCanvas();
    if (!src || !src.width) return null;
    const s = Math.min(1, 1024 / Math.max(src.width, src.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(src.width * s)); cv.height = Math.max(1, Math.round(src.height * s));
    const g = cv.getContext('2d');
    g.drawImage(src, 0, 0, cv.width, cv.height);
    g.globalCompositeOperation = 'saturation'; g.fillStyle = 'hsl(0,0%,50%)'; g.globalAlpha = 0.55; g.fillRect(0, 0, cv.width, cv.height);
    this._map = cv;
    return cv;
  }

  // ---------- TSD ----------
  pTSD(d) {
    const { c, w, h, u } = this, r = d.r || {}, own = d.own || {}, car = d.carrier || {};
    const hdg = num(r.heading, num(own.heading)), hr = hdg * D2R, ch = Math.cos(hr), sh = Math.sin(hr);
    const rng = this.range, cx = w * 0.5, cy = h * 0.7, R = h * 0.47, k = R / (rng * 1852);
    const ox = num(own.x), oz = num(own.z);
    const P = (x, z) => { const dx = x - ox, dz = z - oz; return [cx + (dx * ch + dz * sh) * k, cy + (-dx * sh + dz * ch) * k]; };
    c.save();
    c.beginPath(); c.rect(w * 0.075, h * 0.08, w * 0.85, h * 0.84); c.clip();
    const mw = this.world.mapWindow?.(ox, oz), map = this.world.mapWindow ? mw?.canvas : this.mapImg(), b = mw || this.world.bounds; // Türkiye: sharp local chart
    if (map && b) {
      c.save(); c.globalAlpha = 0.2; c.translate(cx, cy); c.rotate(-hr); c.scale(k, k); // faint: the real TSD is black
      c.drawImage(map, b.minX - ox, b.minZ - oz, b.maxX - b.minX, b.maxZ - b.minZ);
      c.restore();
    }
    // range rings
    c.strokeStyle = K.dim; this.lw(0.3);
    c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
    c.setLineDash([u * 1.2, u * 1.4]); c.beginPath(); c.arc(cx, cy, R / 2, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    this.t(String(rng / 2), cx + R / 2 * 0.71 + u, cy - R / 2 * 0.71 - u, 3.2, K.dim, 'left');
    // compass rose on outer ring
    c.strokeStyle = K.w; this.lw(0.3); c.beginPath();
    for (let a = 0; a < 360; a += 5) {
      const q = (a - hdg) * D2R, sx = Math.sin(q), sy = -Math.cos(q), l = a % 30 === 0 ? 2.6 : a % 10 === 0 ? 1.6 : 0.8;
      const ex = cx + sx * R, ey = cy + sy * R;
      if (ey > h * 0.8 && (ex < w * 0.3 || ex > w * 0.7)) continue;
      c.moveTo(ex, ey); c.lineTo(cx + sx * (R - l * u), cy + sy * (R - l * u));
    }
    c.stroke();
    for (let a = 0; a < 360; a += 30) {
      const q = (a - hdg) * D2R, rr = R - u * 5;
      const lx = cx + Math.sin(q) * rr, ly = cy - Math.cos(q) * rr;
      if (Math.abs(((a - hdg + 540) % 360) - 180) < 8 || lx < w * 0.12 || lx > w * 0.88 || ly > h * 0.8) continue; // keep clear of heading box / OSBs / data
      this.t(a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : String(a / 10), lx, ly, 3.3, K.w);
    }
    // airports
    for (const ap of this.world.airports || []) {
      const [px, py] = P(num(ap.x), num(ap.z));
      if (px < -50 || py < -50 || px > w + 50 || py > h + 50) continue;
      c.strokeStyle = K.c; this.lw(0.55); c.beginPath();
      for (const rw of ap.runways || []) {
        const q = num(rw.heading) * D2R, half = Math.max(num(rw.length, 2500) / 2 * k, u * 1.4);
        const [rx, ry] = P(num(rw.cx, ap.x), num(rw.cz, ap.z)), a = q - hr;
        c.moveTo(rx - Math.sin(a) * half, ry + Math.cos(a) * half); c.lineTo(rx + Math.sin(a) * half, ry - Math.cos(a) * half);
      }
      c.stroke();
      this.lw(0.25); c.beginPath(); c.arc(px, py, u * 2.2, 0, Math.PI * 2); c.stroke();
      this.t(ap.id || '', px + u * 3, py + u * 2.6, 3.2, K.c, 'left');
    }
    // carrier
    let cvx = null, cvy = null;
    if (car.x != null && car.z != null) [cvx, cvy] = P(num(car.x), num(car.z));
    else if (car.brg != null && car.dist != null) { const q = (num(car.brg) - hdg) * D2R, dd = num(car.dist) * 1852 * k; cvx = cx + Math.sin(q) * dd; cvy = cy - Math.cos(q) * dd; }
    if (cvx != null) {
      c.strokeStyle = K.m; this.lw(0.45); c.beginPath(); c.moveTo(cx, cy); c.lineTo(cvx, cvy); c.stroke();
      const inside = Math.hypot(cvx - cx, cvy - cy) < R;
      if (inside) {
        c.save(); c.translate(cvx, cvy); c.rotate((num(car.heading) - hdg) * D2R);
        const s = u * 1.25; c.beginPath(); // hull with flight-deck overhang and angled deck
        c.moveTo(0, -3.4 * s); c.lineTo(1.0 * s, -2.2 * s); c.lineTo(1.3 * s, 0.6 * s); c.lineTo(1.0 * s, 2.8 * s); c.lineTo(-1.0 * s, 2.8 * s);
        c.lineTo(-1.1 * s, 1.6 * s); c.lineTo(-1.9 * s, 0.4 * s); c.lineTo(-1.6 * s, -0.4 * s); c.lineTo(-0.9 * s, -2.2 * s); c.closePath();
        c.fillStyle = '#000'; c.fill(); c.strokeStyle = K.w; this.lw(0.4); c.stroke();
        c.beginPath(); c.moveTo(-1.4 * s, -0.2 * s); c.lineTo(0.5 * s, 2.4 * s); c.stroke();
        c.fillStyle = K.w; c.fillRect(0.75 * s, -0.4 * s, 0.4 * s, 1.0 * s);
        c.restore();
        this.t('CVN-78', cvx + u * 3.6, cvy - u * 2.4, 3.1, K.w, 'left');
      } else {
        const q = Math.atan2(cvx - cx, -(cvy - cy));
        c.save(); c.translate(cx + Math.sin(q) * (R + u * 1.6), cy - Math.cos(q) * (R + u * 1.6)); c.rotate(q);
        c.fillStyle = K.m; c.beginPath(); c.moveTo(0, -u * 1.4); c.lineTo(u * 1.2, u * 1.2); c.lineTo(-u * 1.2, u * 1.2); c.closePath(); c.fill();
        c.restore();
      }
    }
    // ownship
    c.fillStyle = K.w; this.plan(cx, cy + u * 0.5, u * 2.6); c.fill();
    c.restore();
    // heading box
    c.fillStyle = '#000'; c.fillRect(cx - u * 5, cy - R - u * 7.2, u * 10, u * 5.2);
    this.tb(p3(hdg), cx, cy - R - u * 4.6, 4, K.w);
    this.ln(cx, cy - R - u * 2, cx, cy - R + u * 1.5, K.w, 0.5);
    // corner data blocks
    this.lv('GS', d.r ? grp(num(r.gs)) : '---', w * 0.095, h * 0.1);
    this.lv('ALT', d.r ? grp(num(r.altitude)) : '---', w * 0.905, h * 0.1, 'right');
    const cv = car.brg != null ? `${p3(num(car.brg))}/${num(car.dist).toFixed(num(car.dist) < 10 ? 1 : 0)}` : '---/--';
    this.t('CVN-78', w * 0.095, h * 0.845, 3.2, K.m, 'left');
    this.t(cv, w * 0.095, h * 0.888, 4, K.m, 'left');
    this.t('TIME', w * 0.905, h * 0.845, 3.2, K.c, 'right');
    this.t(d.time != null ? hhmm(d.time, 1) : '--:--', w * 0.905, h * 0.888, 4, K.g, 'right');
  }

  // ---------- ENG ----------
  gauge(x, y, r, v, lo, hi, bands, txt, warn) {
    const c = this.c, u = this.u, a0 = 150 * D2R, sw = 240 * D2R;
    const A = (val) => a0 + clamp((val - lo) / (hi - lo), 0, 1) * sw;
    const av = A(v);
    c.fillStyle = 'rgba(80,200,120,0.16)';
    c.beginPath(); c.moveTo(x, y); c.arc(x, y, r, a0, av); c.closePath(); c.fill();
    this.lw(0.4);
    for (const [b0, b1, col] of bands) { c.strokeStyle = col; c.beginPath(); c.arc(x, y, r, A(b0), A(b1)); c.stroke(); }
    c.strokeStyle = K.w; c.beginPath();
    for (let i = 0; i <= 8; i++) { const q = a0 + sw * i / 8, l = i % 4 === 0 ? 0.2 : 0.11; c.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); c.lineTo(x + Math.cos(q) * r * (1 - l), y + Math.sin(q) * r * (1 - l)); }
    c.stroke();
    c.strokeStyle = warn || K.w; this.lw(0.6); c.beginPath();
    c.moveTo(x + Math.cos(av) * r * 0.15, y + Math.sin(av) * r * 0.15); c.lineTo(x + Math.cos(av) * r * 1.04, y + Math.sin(av) * r * 1.04); c.stroke();
    const bw = r * 1.12, by = y + r * 0.52;
    c.fillStyle = warn === K.r ? K.r : '#000'; c.fillRect(x - bw / 2, by - u * 2.6, bw, u * 5.2);
    c.strokeStyle = warn || K.w; this.lw(0.3); c.strokeRect(x - bw / 2, by - u * 2.6, bw, u * 5.2);
    this.t(txt, x + bw / 2 - u * 1, by + u * 0.2, 4.2, warn === K.r ? '#000' : warn || K.g, 'right');
  }

  pENG(d) {
    const { c, w, h, u } = this, e = d.eng || {};
    const n2 = num(e.n2), ftit = num(e.ftit), noz = clamp(num(e.nozzle), 0, 1), ab = clamp(num(e.ab), 0, 1);
    const st = ab > 0.001 ? Math.min(5, Math.ceil(ab * 5)) : 0;
    const thr = num(e.thrust) / 2000, ff = num(e.fuelFlow) * PPH / 2, oil = num(e.oil);
    const fCol = ftit > 960 ? K.r : ftit > 900 ? K.y : null;
    const run = e.running !== false;
    const cols = [w * 0.3, w * 0.7], R = u * 9.5;
    this.ln(w * 0.5, h * 0.14, w * 0.5, h * 0.8, K.faint, 0.3);
    for (const x of cols) {
      this.t(x < w / 2 ? 'L' : 'R', x, h * 0.12, 4, run ? K.w : K.y);
      this.gauge(x, h * 0.24, R, n2, 0, 110, [[0, 100, K.w], [100, 105, K.y], [105, 110, K.r]], n2.toFixed(0), n2 > 105 ? K.r : n2 > 100 ? K.y : null);
      this.gauge(x, h * 0.44, R, ftit, 200, 1100, [[200, 900, K.w], [900, 960, K.y], [960, 1100, K.r]], ftit.toFixed(0), fCol);
      // nozzle bar
      const bw = w * 0.15, bx = x - bw / 2, by = h * 0.595;
      c.strokeStyle = K.w; this.lw(0.3); c.strokeRect(bx, by - u * 1.1, bw, u * 2.2);
      c.fillStyle = K.g; c.fillRect(bx + 1, by - u * 1.1 + 1, (bw - 2) * noz, u * 2.2 - 2);
      this.t((noz * 100).toFixed(0), x + bw / 2 + u * 1.2, by, 3.8, K.g, 'left');
      // AB stages
      const sw = bw / 5;
      for (let i = 0; i < 5; i++) {
        const sx = bx + i * sw + u * 0.4, sy = h * 0.645 - u * 1.3;
        if (i < st) { c.fillStyle = K.y; c.fillRect(sx, sy, sw - u * 0.8, u * 2.6); }
        c.strokeStyle = i < st ? K.y : K.dim; c.strokeRect(sx, sy, sw - u * 0.8, u * 2.6);
      }
      this.t(String(st), x + bw / 2 + u * 1.2, h * 0.645, 3.4, st ? K.y : K.g, 'left');
      this.t(thr.toFixed(0), x + u * 6, h * 0.70, 4, K.g, 'right');
      this.t(grp(ff), x + u * 6, h * 0.745, 4, K.g, 'right');
      this.t(oil.toFixed(0), x + u * 6, h * 0.79, 4, oil < 15 && run ? K.y : K.g, 'right');
    }
    const lab = [['N2 %', 0.24], ['FTIT °C', 0.44], ['NOZ %', 0.595], ['AB', 0.645], ['THRST kN', 0.70], ['FF PPH', 0.745], ['OIL PSI', 0.79]];
    for (const [s, y] of lab) { c.fillStyle = '#000'; this.font(3.2); const tw = c.measureText(s).width; c.fillRect(w / 2 - tw / 2 - u, h * y - u * 1.8, tw + u * 2, u * 3.6); this.t(s, w / 2, h * y, 3.2, K.c); }
    // throttle bar
    const tx0 = w * 0.2, tx1 = w * 0.8, ty = h * 0.885, tv = clamp(num(d.throttle), 0, 1), X = (v) => tx0 + (tx1 - tx0) * v;
    c.strokeStyle = K.w; this.lw(0.3); c.strokeRect(tx0, ty - u * 1, tx1 - tx0, u * 2);
    c.fillStyle = K.g; c.fillRect(tx0 + 1, ty - u + 1, (X(Math.min(tv, 0.78)) - tx0) - 1, u * 2 - 2);
    if (tv > 0.8) { c.fillStyle = K.y; c.fillRect(X(0.8), ty - u + 1, X(tv) - X(0.8), u * 2 - 2); }
    this.ln(X(0.78), ty - u * 2.2, X(0.78), ty + u * 2.2, K.w, 0.5);
    this.t('PLA', tx0 - u * 1.2, ty, 3.2, K.c, 'right');
    this.t('MIL', X(0.78), ty - u * 3.6, 3.2, K.w);
    this.t('AB', X(0.9), ty - u * 3.6, 3.2, K.y);
    if (e.jfs) this.t('JFS', w * 0.905, h * 0.12, 3.2, K.g, 'right');
    if (!run) this.tb('ENG OFF', w * 0.095, h * 0.12, 3.2, K.y, 'left');
  }

  // ---------- FUEL ----------
  pFUEL(d) {
    const { c, w, h, u } = this, e = d.eng || {};
    const kg = clamp(num(e.fuel), 0, FUEL_MAX), lb = kg * LB, f = kg / FUEL_MAX;
    const pph = num(e.fuelFlow) * PPH, endur = pph > 1 ? lb / pph * 60 : null;
    const low = lb < BINGO;
    this.t('TOTAL LB', w * 0.38, h * 0.12, 3.2, K.c);
    this.t(grp(lb), w * 0.38, h * 0.175, 7, low ? K.r : K.g);
    // tank levels by drain order: wings, F1, aft, feed
    let rem = f; const lvl = [];
    for (let o = 3; o >= 0; o--) {
      const share = TANKS.filter((t) => t.ord === o).reduce((s, t) => s + t.cap, 0);
      lvl[o] = clamp(rem / share, 0, 1); rem = Math.max(0, rem - share);
    }
    const cx = w * 0.38, cy = h * 0.53, L = h * 0.27;
    for (const tk of TANKS) {
      const lv = lvl[tk.ord];
      let y0 = Infinity, y1 = -Infinity;
      for (const p of tk.p) { y0 = Math.min(y0, cy + p[1] * L); y1 = Math.max(y1, cy + p[1] * L); }
      c.save(); this.poly(tk.p, cx, cy, L, tk.side); c.clip();
      c.fillStyle = lv < 0.15 ? 'rgba(255,198,52,0.55)' : 'rgba(79,239,120,0.45)';
      c.fillRect(cx - L, y1 - (y1 - y0) * lv, 2 * L, (y1 - y0) * lv + 1);
      c.restore();
      this.poly(tk.p, cx, cy, L, tk.side); c.strokeStyle = K.g; this.lw(0.3); c.stroke();
    }
    this.plan(cx, cy, L); c.strokeStyle = K.w; this.lw(0.3); c.stroke();
    this.fins(cx, cy, L, K.dim);
    // vertical quantity tape with bingo marker
    const tx = w * 0.79, ty0 = h * 0.24, ty1 = h * 0.8, Y = (v) => ty1 - (ty1 - ty0) * clamp(v / 18000, 0, 1);
    c.strokeStyle = K.w; this.lw(0.3); c.strokeRect(tx - u * 1.4, ty0, u * 2.8, ty1 - ty0);
    c.fillStyle = low ? K.r : K.g; c.fillRect(tx - u * 1.4 + 1, Y(lb), u * 2.8 - 2, ty1 - Y(lb));
    for (let v = 0; v <= 18000; v += 3000) { this.ln(tx - u * 1.4, Y(v), tx - u * 2.6, Y(v), K.w, 0.3); this.t(String(v / 1000), tx - u * 3.4, Y(v), 3.2, K.dim, 'right'); }
    this.ln(tx - u * 2.6, Y(BINGO), tx + u * 3, Y(BINGO), K.y, 0.6);
    this.t('BINGO', tx + u * 3.6, Y(BINGO), 3.1, K.y, 'left');
    this.t('x1000', tx, ty0 - u * 4.6, 3.2, K.dim);
    // bottom readouts
    this.lv('FF PPH', grp(pph), w * 0.12, h * 0.835);
    this.lv('ENDUR MIN', endur == null ? '---' : endur > 999 ? '999+' : endur.toFixed(0), w * 0.38, h * 0.835, 'center', endur != null && endur < 10 ? K.y : K.g);
    this.lv('BINGO LB', grp(BINGO), w * 0.88, h * 0.835, 'right', low ? K.r : K.g);
    if (low) this.tb('BINGO', w * 0.88, h * 0.13, 3.9, K.r, 'right');
  }

  // ---------- FCS ----------
  defl(x, y, val, max, lab, side, cv) { // small vertical deflection scale, + = trailing edge down
    const c = this.c, u = this.u, hh = u * 4.4, py = y + clamp(val / max, -1, 1) * hh;
    this.ln(x, y - hh, x, y + hh, K.w, 0.3);
    this.ln(x - u * 1, y, x + u * 1, y, K.w, 0.3);
    for (const s of [-1, 1]) this.ln(x - u * 0.6, y + s * hh, x + u * 0.6, y + s * hh, K.w, 0.3);
    c.fillStyle = cv || K.g; c.beginPath();
    c.moveTo(x - side * u * 0.5, py); c.lineTo(x - side * u * 2.1, py - u * 1.1); c.lineTo(x - side * u * 2.1, py + u * 1.1); c.closePath(); c.fill();
    const al = side > 0 ? 'left' : 'right', tx = x + side * u * 1.6;
    this.t(lab, tx, y - u * 2.2, 3.0, K.c, al);
    this.t(`${Math.abs(val).toFixed(0)}${Math.abs(val) < 0.5 ? '' : val > 0 ? 'D' : 'U'}`, tx, y + u * 2.2, 3.8, K.g, al);
  }

  pFCS(d) {
    const { c, w, h, u } = this, s = d.surf || {}, f = d.fcs || {};
    const el = clamp(num(s.elevator), -1, 1), ai = clamp(num(s.aileron), -1, 1), ru = clamp(num(s.rudder), -1, 1);
    const fl = clamp(num(d.flap), 0, 1), sb = clamp(num(d.sb), 0, 1);
    const stab = [clamp(-el * 25 + ai * 8, -30, 30), clamp(-el * 25 - ai * 8, -30, 30)]; // L, R (+ TED)
    const flp = [clamp(fl * 25 + ai * 15 + sb * 15, -35, 35), clamp(fl * 25 - ai * 15 + sb * 15, -35, 35)];
    const ail = [clamp(ai * 25 - sb * 25, -30, 30), clamp(-ai * 25 - sb * 25, -30, 30)];
    const rud = [clamp(ru * 30 - sb * 25, -30, 30), clamp(ru * 30 + sb * 25, -30, 30)]; // + = TE right
    const cx = w * 0.5, cy = h * 0.385, L = h * 0.265;
    // surfaces
    const surf = (pts, v, max) => {
      for (let i = 0; i < 2; i++) {
        const sd = i ? 1 : -1, a = Math.min(1, Math.abs(v[i]) / max);
        this.poly(pts, cx, cy, L, sd);
        c.fillStyle = `rgba(79,239,120,${0.18 + a * 0.6})`; c.fill();
        c.strokeStyle = K.g; this.lw(0.3); c.stroke();
      }
    };
    surf(STAB, stab, 25); surf(FLP, flp, 25); surf(AIL, ail, 25);
    this.plan(cx, cy, L); c.strokeStyle = K.w; this.lw(0.3); c.stroke();
    this.fins(cx, cy, L, K.w);
    // rudders, swung by deflection (top view)
    for (let i = 0; i < 2; i++) {
      const sd = i ? 1 : -1, hx = cx + RUD_HINGE[0] * L * sd, hy = cy + RUD_HINGE[1] * L, q = rud[i] * D2R, rl = L * 0.13;
      c.strokeStyle = K.g; this.lw(0.8); c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx + Math.sin(q) * rl, hy + Math.cos(q) * rl); c.stroke();
    }
    // deflection scales
    for (let i = 0; i < 2; i++) {
      const sd = i ? 1 : -1, x = cx + sd * L * 0.98;
      this.defl(x, cy - L * 0.25, ail[i], 30, 'AIL', sd);
      this.defl(x, cy + L * 0.3, flp[i], 35, 'FLPRN', sd);
      this.defl(x, cy + L * 0.85, stab[i], 30, 'STAB', sd);
    }
    const rs = (v) => `${Math.abs(v).toFixed(0)}${Math.abs(v) < 0.5 ? '' : v > 0 ? 'R' : 'L'}`;
    this.t('RUD', cx, cy + L * 1.22, 3.0, K.c);
    this.t(rs(rud[0]), cx - u * 4, cy + L * 1.22, 3.8, K.g, 'right');
    this.t(rs(rud[1]), cx + u * 4, cy + L * 1.22, 3.8, K.g, 'left');
    // bottom: G / AOA / mode / TVC
    const g = num(f.nzF, 1), lim = !!f.limiting, mode = { ground: 'GND', tol: 'T/O-LDG', cruise: 'CRUISE' }[f.mode] || '---';
    const by = h * 0.775;
    this.lv('G', g.toFixed(1), w * 0.1, by, 'left', g > 9 || g < -3 ? K.r : g > 7.5 ? K.y : K.g, 5);
    this.t(`MAX ${num(d.maxG, g).toFixed(1)}`, w * 0.1, by + u * 9.5, 3.2, K.w, 'left');
    const aoa = num(f.alpha, num(d.r && d.r.alpha));
    this.lv('AOA', aoa.toFixed(1), w * 0.33, by, 'left', aoa > 26 ? K.y : K.g, 5);
    this.t('FLCS', w * 0.55, by, 3.2, K.c, 'center');
    this.tb(mode, w * 0.55, by + u * 4.6, 3.9, K.w);
    if (lim) this.tb('LIMIT', w * 0.55, by + u * 10, 3.2, '#000', 'center', K.y, K.y);
    // TVC side view
    const tv = num(f.tvc) / D2R, nx = w * 0.8, ny = by + u * 4.6;
    this.t('TVC', w * 0.905, by, 3.2, K.c, 'right');
    // aft fuselage (side view, nose left) + 2D nozzle swung by TVC (+ nose up = exit up)
    const hx = nx - u * 1;
    c.strokeStyle = K.w; this.lw(0.3); c.beginPath();
    c.moveTo(nx - u * 11, ny - u * 2.6); c.lineTo(hx, ny - u * 2.0); c.lineTo(hx, ny + u * 2.0); c.lineTo(nx - u * 11, ny + u * 2.6); c.stroke();
    c.setLineDash([u * 0.8, u * 0.8]); this.ln(hx, ny, hx + u * 8, ny, K.dim, 0.25); c.setLineDash([]);
    c.save(); c.translate(hx, ny); c.rotate(-clamp(tv, -20, 20) * D2R * 1.5);
    c.beginPath(); c.moveTo(0, -u * 2.0); c.lineTo(u * 5, -u * 1.2); c.lineTo(u * 5, u * 1.2); c.lineTo(0, u * 2.0); c.closePath();
    c.fillStyle = 'rgba(79,239,120,0.3)'; c.fill(); c.strokeStyle = K.g; this.lw(0.45); c.stroke();
    c.restore();
    this.t(`${tv >= 0 ? '+' : ''}${tv.toFixed(1)}°`, w * 0.905, by + u * 9.5, 3.8, K.g, 'right');
    this.t(`SPD BRK ${(sb * 100).toFixed(0)}%`, w * 0.095, h * 0.12, 3.2, sb > 0.02 ? K.g : K.dim, 'left');
    this.t(`FLAP ${(fl * 25).toFixed(0)}°`, w * 0.905, h * 0.12, 3.2, fl > 0.02 ? K.g : K.dim, 'right');
  }

  // ---------- attitude / tapes (ADI + ISFD) ----------
  attitude(x0, y0, aw, ah, cx, cy, pitch, bank, ppd, sky, gnd, lad, lsz = 3.1) {
    const c = this.c, u = this.u;
    c.save(); c.beginPath(); c.rect(x0, y0, aw, ah); c.clip();
    c.translate(cx, cy); c.rotate(-bank * D2R); c.translate(0, pitch * ppd);
    const big = (aw + ah) * 2;
    c.fillStyle = sky; c.fillRect(-big, -big, big * 2, big);
    c.fillStyle = gnd; c.fillRect(-big, 0, big * 2, big);
    this.ln(-big, 0, big, 0, K.w, 0.35);
    c.strokeStyle = K.w; this.lw(0.3);
    const p0 = Math.ceil((pitch - ah / ppd * 0.6) / 5) * 5, p1 = pitch + ah / ppd * 0.6;
    for (let p = p0; p <= p1; p += 5) {
      if (p === 0 || Math.abs(p) > 90) continue;
      const y = -p * ppd, half = (p % 10 === 0 ? 0.11 : 0.05) * lad;
      c.beginPath();
      if (p < 0) c.setLineDash([u * 1, u * 0.8]);
      c.moveTo(-half, y); c.lineTo(half, y); c.stroke(); c.setLineDash([]);
      if (p % 10 === 0) { this.t(String(Math.abs(p)), -half - u * 0.8, y, lsz, K.w, 'right'); this.t(String(Math.abs(p)), half + u * 0.8, y, lsz, K.w, 'left'); }
    }
    c.restore();
  }
  bankScale(cx, cy, r, bank, sz = 1) {
    const c = this.c, u = this.u;
    c.strokeStyle = K.w; this.lw(0.3); c.beginPath(); c.arc(cx, cy, r, (-90 - 60) * D2R, (-90 + 60) * D2R); c.stroke();
    c.beginPath();
    for (const a of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
      const q = (a - 90) * D2R, l = (Math.abs(a) === 30 || Math.abs(a) === 60 ? 2.2 : 1.3) * u * sz;
      c.moveTo(cx + Math.cos(q) * r, cy + Math.sin(q) * r); c.lineTo(cx + Math.cos(q) * (r + l), cy + Math.sin(q) * (r + l));
    }
    c.stroke();
    c.fillStyle = K.w; c.beginPath(); c.moveTo(cx, cy - r); c.lineTo(cx - u * 1.2 * sz, cy - r - u * 2 * sz); c.lineTo(cx + u * 1.2 * sz, cy - r - u * 2 * sz); c.closePath(); c.fill();
    c.save(); c.translate(cx, cy); c.rotate(-bank * D2R);
    c.fillStyle = K.y; c.beginPath(); c.moveTo(0, -r + u * 0.3); c.lineTo(-u * 1.3 * sz, -r + u * 2.4 * sz); c.lineTo(u * 1.3 * sz, -r + u * 2.4 * sz); c.closePath(); c.fill();
    c.restore();
  }
  wings(cx, cy, s) { // fixed aircraft reference
    const c = this.c;
    c.fillStyle = '#000'; c.strokeStyle = K.y; this.lw(0.5);
    for (const sd of [-1, 1]) {
      c.beginPath(); c.moveTo(cx + sd * s * 1.2, cy - s * 0.12); c.lineTo(cx + sd * s * 0.45, cy - s * 0.12); c.lineTo(cx + sd * s * 0.45, cy + s * 0.3);
      c.lineTo(cx + sd * s * 0.33, cy + s * 0.3); c.lineTo(cx + sd * s * 0.33, cy + s * 0.12); c.lineTo(cx + sd * s * 1.2, cy + s * 0.12); c.closePath(); c.fill(); c.stroke();
    }
    c.fillRect(cx - s * 0.08, cy - s * 0.08, s * 0.16, s * 0.16); c.strokeRect(cx - s * 0.08, cy - s * 0.08, s * 0.16, s * 0.16);
  }
  // vertical tape; side: -1 = speed (pointer on right), +1 = alt (pointer on left)
  vtape(x0, y0, tw, th, val, ppu, minor, major, fmt, side, sz, box) {
    const c = this.c, u = this.u, cy = y0 + th / 2;
    c.save(); c.beginPath(); c.rect(x0, y0, tw, th); c.clip();
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(x0, y0, tw, th);
    const edge = side < 0 ? x0 + tw : x0;
    c.strokeStyle = K.w; this.lw(0.3); c.beginPath();
    const span = th / 2 / ppu, v0 = Math.ceil((val - span) / minor) * minor;
    for (let v = v0; v <= val + span; v += minor) {
      const y = cy - (v - val) * ppu, l = v % major === 0 ? u * 1.8 : u * 1;
      c.moveTo(edge, y); c.lineTo(edge + side * l, y);
    }
    c.stroke();
    for (let v = Math.ceil((val - span) / major) * major; v <= val + span; v += major) {
      if (v < 0) continue;
      this.t(fmt(v), edge + side * u * 2.5, cy - (v - val) * ppu, sz * 0.8, K.w, side < 0 ? 'right' : 'left');
    }
    c.restore();
    c.strokeStyle = K.dim; this.lw(0.25); c.strokeRect(x0, y0, tw, th);
    // readout box
    const bh = u * sz * 1.5, bx0 = side < 0 ? x0 : x0 + u * 1.2, bw = tw - u * 1.2;
    c.fillStyle = '#000'; c.beginPath();
    if (side < 0) { c.moveTo(bx0, cy - bh / 2); c.lineTo(bx0 + bw, cy - bh / 2); c.lineTo(bx0 + bw + u * 1.2, cy); c.lineTo(bx0 + bw, cy + bh / 2); c.lineTo(bx0, cy + bh / 2); }
    else { c.moveTo(bx0 + bw, cy - bh / 2); c.lineTo(bx0, cy - bh / 2); c.lineTo(bx0 - u * 1.2, cy); c.lineTo(bx0, cy + bh / 2); c.lineTo(bx0 + bw, cy + bh / 2); }
    c.closePath(); c.fill(); c.strokeStyle = K.w; this.lw(0.35); c.stroke();
    this.t(box, side < 0 ? bx0 + bw - u * 0.6 : bx0 + bw - u * 0.6, cy + u * 0.15, sz, K.w, 'right');
  }
  htape(x0, y0, tw, th, hdg, ppd, sz) {
    const c = this.c, u = this.u, cx = x0 + tw / 2;
    c.save(); c.beginPath(); c.rect(x0, y0, tw, th); c.clip();
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(x0, y0, tw, th);
    c.strokeStyle = K.w; this.lw(0.3); c.beginPath();
    const span = tw / 2 / ppd;
    for (let a = Math.ceil((hdg - span) / 5) * 5; a <= hdg + span; a += 5) {
      const x = cx + (a - hdg) * ppd; c.moveTo(x, y0); c.lineTo(x, y0 + (a % 10 === 0 ? u * 1.6 : u * 0.9));
      if (a % 10 === 0) { const n = wrap(a) / 10; this.t(n === 0 ? 'N' : n === 9 ? 'E' : n === 18 ? 'S' : n === 27 ? 'W' : String(n).padStart(2, '0'), x, y0 + th * 0.66, sz * 0.8, K.w); }
    }
    c.stroke(); c.restore();
    c.strokeStyle = K.dim; this.lw(0.25); c.strokeRect(x0, y0, tw, th);
    c.fillStyle = '#000'; const bw = u * sz * 2.3; c.fillRect(cx - bw / 2, y0 - u * sz * 0.2, bw, th * 0.98 + u * sz * 0.2);
    c.strokeStyle = K.w; this.lw(0.35); c.strokeRect(cx - bw / 2, y0 - u * sz * 0.2, bw, th * 0.98 + u * sz * 0.2);
    this.t(p3(hdg), cx, y0 + th * 0.5, sz, K.w);
  }

  pADI(d) {
    const { c, w, h, u } = this, r = d.r || {};
    const pitch = num(r.pitch), bank = num(r.bank), hdg = num(r.heading), spd = num(d.cas, num(r.ias)), alt = num(r.altitude), vsi = num(r.vsi);
    const ax0 = w * 0.25, ay0 = h * 0.12, aw = w * 0.5, ah = h * 0.64, cx = ax0 + aw / 2, cy = ay0 + ah * 0.52, ppd = ah / 50;
    this.attitude(ax0, ay0, aw, ah, cx, cy, pitch, bank, ppd, K.sky, K.gnd, aw);
    c.strokeStyle = K.dim; this.lw(0.25); c.strokeRect(ax0, ay0, aw, ah);
    this.bankScale(cx, cy, ah * 0.4, bank);
    // flight path marker from AoA (approx, wings level frame)
    const fpm = cy + clamp(num(r.alpha), -10, 25) * ppd;
    c.strokeStyle = K.g; this.lw(0.4); c.beginPath(); c.arc(cx, fpm, u * 1.3, 0, Math.PI * 2);
    c.moveTo(cx - u * 1.3, fpm); c.lineTo(cx - u * 3.4, fpm); c.moveTo(cx + u * 1.3, fpm); c.lineTo(cx + u * 3.4, fpm); c.moveTo(cx, fpm - u * 1.3); c.lineTo(cx, fpm - u * 2.6); c.stroke();
    this.wings(cx, cy, u * 9);
    this.vtape(w * 0.085, ay0, w * 0.15, ah, spd, ah / 120, 10, 20, (v) => String(v), -1, 3.8, spd.toFixed(0));
    this.vtape(w * 0.765, ay0, w * 0.15, ah, alt, ah / 1200, 100, 500, (v) => String(v), 1, 3.8, grp(alt).replace(' ', ''));
    this.t('CAS', w * 0.16, ay0 - u * 2.2, 3.1, K.c);
    this.t('ALT', w * 0.84, ay0 - u * 2.2, 3.1, K.c);
    this.htape(ax0, h * 0.8, aw, h * 0.06, hdg, aw / 60, 3.6);
    this.t(`M ${num(r.mach).toFixed(2)}`, w * 0.09, h * 0.815, 3.8, K.g, 'left');
    this.t(`G ${num(d.fcs && d.fcs.nzF, 1).toFixed(1)}`, w * 0.09, h * 0.86, 3.8, K.g, 'left');
    this.t(`${vsi >= 0 ? '+' : '-'}${grp(Math.abs(vsi))}`, w * 0.915, h * 0.815, 3.8, K.g, 'right');
    this.t('VS FPM', w * 0.915, h * 0.86, 3.2, K.c, 'right');
    this.t(`α ${num(r.alpha).toFixed(1)}`, w * 0.27, ay0 - u * 2.2, 3.1, K.g, 'left');
  }

  pISFD(d) {
    const { c, w, h, u } = this, r = d.r || {};
    const pitch = num(r.pitch), bank = num(r.bank), hdg = num(r.heading), spd = num(d.cas, num(r.ias)), alt = num(r.altitude);
    const cx = w / 2, cy = h * 0.47, ppd = h / 45;
    this.attitude(0, 0, w, h, cx, cy, pitch, bank, ppd, '#2f6ea8', '#7a5230', w * 0.5, 4.6);
    this.bankScale(cx, cy, h * 0.36, bank, 1.6);
    this.wings(cx, cy, u * 11);
    this.vtape(0, h * 0.14, w * 0.24, h * 0.66, spd, h / 130, 10, 20, (v) => String(v), -1, 6.5, spd.toFixed(0));
    this.vtape(w * 0.73, h * 0.14, w * 0.27, h * 0.66, alt, h / 1000, 100, 200, (v) => String(v), 1, 6.5, String(Math.round(alt / 10) * 10));
    this.htape(w * 0.2, h * 0.86, w * 0.6, h * 0.14, hdg, w / 70, 6.5);
    this.t('KT', w * 0.12, h * 0.06, 5, K.w);
    this.t('FT', w * 0.86, h * 0.06, 5, K.w);
  }

  // ---------- SMS ----------
  missile(x, y, len, wid, loaded, col) {
    const c = this.c;
    c.beginPath();
    c.moveTo(x, y - len / 2); c.lineTo(x + wid / 2, y - len / 2 + wid * 1.4); c.lineTo(x + wid / 2, y + len / 2); c.lineTo(x - wid / 2, y + len / 2); c.lineTo(x - wid / 2, y - len / 2 + wid * 1.4); c.closePath();
    c.moveTo(x - wid / 2, y + len / 2 - wid * 2); c.lineTo(x - wid * 1.4, y + len / 2); c.lineTo(x - wid / 2, y + len / 2);
    c.moveTo(x + wid / 2, y + len / 2 - wid * 2); c.lineTo(x + wid * 1.4, y + len / 2); c.lineTo(x + wid / 2, y + len / 2);
    if (loaded) { c.fillStyle = col; c.fill(); }
    c.strokeStyle = loaded ? col : K.dim; this.lw(0.25); c.stroke();
  }

  pSMS(d) {
    const { c, w, h, u } = this, wp = d.weapons || {};
    const n120 = clamp(Math.round(num(wp.aim120, 0)), 0, 6), n9 = clamp(Math.round(num(wp.aim9, 0)), 0, 2), gun = Math.max(0, Math.round(num(wp.gun, 0)));
    const bp = clamp(num(d.bayPos, d.bay ? 1 : 0), 0, 1);
    const door = bp < 0.03 ? 'CLSD' : bp > 0.97 ? 'OPEN' : 'TRAN', dcol = bp < 0.03 ? K.g : K.y;
    const cx = w * 0.43, cy = h * 0.47, L = h * 0.36;
    this.plan(cx, cy, L); c.strokeStyle = K.dim; this.lw(0.3); c.stroke();
    this.fins(cx, cy, L, K.faint);
    // main bay
    const mx0 = cx - L * 0.12, mx1 = cx + L * 0.12, my0 = cy - L * 0.17, my1 = cy + L * 0.3;
    c.strokeStyle = bp > 0.03 ? K.y : K.w; this.lw(0.35); c.strokeRect(mx0, my0, mx1 - mx0, my1 - my0);
    for (let i = 0; i < 6; i++) this.missile(mx0 + (i + 0.5) * (mx1 - mx0) / 6, (my0 + my1) / 2, (my1 - my0) * 0.86, (mx1 - mx0) / 6 * 0.36, i < n120, K.w);
    // side bays
    for (const sd of [-1, 1]) {
      const bx = cx + sd * L * 0.19, by0 = cy - L * 0.42, by1 = cy - L * 0.08;
      c.strokeStyle = bp > 0.03 ? K.y : K.w; this.lw(0.35); c.strokeRect(bx - L * 0.035, by0, L * 0.07, by1 - by0);
      this.missile(bx, (by0 + by1) / 2, (by1 - by0) * 0.84, L * 0.018, (sd < 0 ? 1 : 2) <= n9, K.w);
      this.t(sd < 0 ? 'LB' : 'RB', bx - sd * u * 0.0 + sd * u * 4.5, by0 + u * 1.5, 3.0, K.c, sd < 0 ? 'right' : 'left');
      this.t(door, bx + sd * u * 4.5, by0 + u * 5, 3.2, dcol, sd < 0 ? 'right' : 'left');
    }
    this.t('MAIN BAY', cx, my1 + u * 2.8, 3.0, K.c);
    this.t(door, cx, my1 + u * 6.2, 3.2, dcol);
    // inventory
    const ix = w * 0.905;
    this.t('INVENTORY', ix, h * 0.2, 3.1, K.c, 'right');
    const inv = [['OM-7', n120], ['KM-2', n9], ['TOP 20', gun]];
    inv.forEach(([n, v], i) => { this.t(n, ix - u * 8.5, h * 0.255 + i * u * 5.2, 3.2, K.w, 'right'); this.t(String(v), ix, h * 0.255 + i * u * 5.2, 3.8, v ? K.g : K.y, 'right'); });
    this.t('BAY CMD', ix, h * 0.47, 3.1, K.c, 'right');
    this.t(d.bay ? 'OPEN' : 'AUTO', ix, h * 0.51, 3.4, d.bay ? K.y : K.g, 'right');
    this.t('MASTER ARM', w * 0.095, h * 0.855, 3.1, K.c, 'left');
    this.tb(wp.armed ? 'ARM' : 'SAFE', w * 0.095, h * 0.9, 3.9, wp.armed ? K.y : K.w, 'left');
    this.t('GUN', w * 0.905, h * 0.855, 3.1, K.c, 'right');
    this.t(`${gun} RDS`, w * 0.905, h * 0.9, 3.6, gun ? K.g : K.y, 'right');
  }

  // ---------- CHK ----------
  pCHK(d) {
    const { c, w, h, u } = this, car = d.carrier || {}, f = d.fcs || {};
    const gear = num(d.gear), hook = num(d.hook), can = num(d.canopy), aoa = num(f.alpha, num(d.r && d.r.alpha));
    const cat = String(d.cat || '');
    const T = (b) => (b ? 1 : 0), M = null; // M = manual item, no sensing
    const groups = [
      ['LANDING', [['HOOK', 'DOWN', T(hook > 0.95)], ['GEAR', '3 GREEN', T(gear > 0.99)], ['FLAPS', 'DOWN', T(num(d.flap) > 0.6)], ['SPD BRK', 'RETRACT', T(num(d.sb) < 0.05)], ['AOA', '11.0 ±1', T(gear > 0.99 && Math.abs(aoa - 11) <= 1)], ['BALL', car.ball != null ? 'CALL' : '--', T(car.ball != null)]]],
      ['LAUNCH', [['CANOPY', 'CLOSED', T(can < 0.02)], ['HOOK', 'UP', T(hook < 0.05)], ['FLAPS', 'AUTO', T(f.mode === 'tol')], ['TRIM', 'T/O', M], ['THROTTLE', 'MIL', T(num(d.throttle) >= 0.77)], ['SALUTE', cat ? cat : '--', T(/HOLD|TENS|READY/i.test(cat))]]]
    ];
    let y = h * 0.13;
    const x0 = w * 0.14, x1 = w * 0.9;
    for (const [title, items] of groups) {
      const done = items.filter((i) => i[2] === 1).length, tot = items.filter((i) => i[2] != null).length;
      this.t(title, x0, y, 3.3, K.c, 'left');
      this.t(`${done}/${tot}`, x1, y, 3.3, done === tot ? K.g : K.w, 'right');
      this.ln(x0, y + u * 2.4, x1, y + u * 2.4, K.faint, 0.3);
      y += u * 5.4;
      for (const [name, val, st] of items) {
        const bx = x0 + u * 1.5, s = u * 2.6;
        c.strokeStyle = st === 1 ? K.g : K.dim; this.lw(0.3); c.strokeRect(bx - s / 2, y - s / 2, s, s);
        if (st === 1) this.check(bx, y, s * 0.7, K.g);
        const col = st === 1 ? K.g : st == null ? K.dim : K.w;
        this.t(name, x0 + u * 5, y, 3.8, col, 'left');
        c.strokeStyle = K.faint; this.lw(0.25); c.setLineDash([u * 0.4, u * 1.2]); c.beginPath();
        this.font(3.8); const nw = c.measureText(name).width; c.moveTo(x0 + u * 6 + nw, y + u * 0.8); c.lineTo(x1 - u * 20, y + u * 0.8); c.stroke(); c.setLineDash([]);
        this.t(val, x1, y, 3.8, col, 'right');
        y += u * 4.9;
      }
      y += u * 3;
    }
  }

  // ---------- UFD: CNI ----------
  pCNI(d) {
    const { w, h } = this, car = d.carrier || {}, s = h / this.u; // font in % of min(w,h)=h
    const sz = 0.105 * s, rows = [0.15, 0.33, 0.51, 0.69, 0.87].map((r) => r * h);
    const G = K.g, x0 = w * 0.03, x1 = w * 0.25, x2 = w * 0.56, x3 = w * 0.74;
    const L = (txt, x, y, col = G) => this.t(txt, x, y, sz, col, 'left');
    L('UHF', x0, rows[0]); this.tb('251.300', x1, rows[0], sz, K.w, 'left');
    L('VHF', x0, rows[1]); L('127.800', x1, rows[1]);
    L('TCN', x0, rows[2]); this.tb('44X', x1, rows[2], sz, K.w, 'left');
    L('ICLS', x0, rows[3]); L('CH 07', x1, rows[3], car.icls ? K.w : G);
    L('IFF', x0, rows[4]); L('M3 4521', x1, rows[4]);
    L('CVN78', x2, rows[0], K.c);
    L(car.brg != null ? `${p3(num(car.brg))}°` : '---°', x2, rows[1]);
    L(car.dist != null ? `${num(car.dist).toFixed(1)}NM` : '--.-NM', x3 + w * 0.04, rows[1]);
    L('LOC', x2, rows[2], car.icls ? G : K.dim); L('GS', x3 + w * 0.04, rows[2], car.icls ? G : K.dim);
    L('WIND', x2, rows[3], K.c); L(d.wind || '---/--', x3 + w * 0.04, rows[3]);
    L('TIME', x2, rows[4], K.c); L(d.time != null ? hhmm(d.time) + 'L' : '--:--', x3 + w * 0.04, rows[4]);
    this.ln(w * 0.53, h * 0.06, w * 0.53, h * 0.94, K.faint, 0.6);
  }

  // ---------- UFD: ICAWS ----------
  pICAWS(d) {
    const { c, w, h } = this, s = h / this.u, sz = 0.1 * s;
    const RED = /PULL UP|FIRE|ENGINE|OVERSPEED|OVSPD|STALL/;
    const warn = Array.isArray(d.warn) ? d.warn.filter((x) => typeof x === 'string' && x) : [];
    const items = [];
    for (const m of warn) if (RED.test(m)) items.push([m, 'W']);
    for (const m of warn) if (!RED.test(m)) items.push([m, 'C']);
    if (num(d.canopy) > 0.02 && !d.parking && num(d.r && d.r.ias) > 40) items.push(['CANOPY', 'C']);
    const adv = [];
    if (num(d.gear) > 0.99) adv.push('GEAR DN');
    if (num(d.hook) > 0.9) adv.push('HOOK DN');
    if (num(d.bayPos, d.bay ? 1 : 0) > 0.05) adv.push('BAY OPEN');
    if (num(d.sb) > 0.1) adv.push('SPD BRK');
    if (d.parking) adv.push('PRK BRK');
    if (d.cat) adv.push(String(d.cat).toUpperCase());
    if (d.wire) adv.push('WIRE ' + d.wire);
    if (d.eng && d.eng.jfs) adv.push('JFS RUN');
    for (const a of adv) items.push([a, 'A']);
    const nW = items.filter((i) => i[1] === 'W').length, nC = items.filter((i) => i[1] === 'C').length;
    this.t('ICAWS', w * 0.03, h * 0.1, 0.075 * s, K.c, 'left');
    this.t(`W${nW} C${nC} A${adv.length}`, w * 0.97, h * 0.1, 0.075 * s, K.dim, 'right');
    this.ln(w * 0.02, h * 0.19, w * 0.98, h * 0.19, K.faint, 0.6);
    if (!items.length) { this.t('NO MESSAGES', w / 2, h * 0.58, sz, K.dim); return; }
    // left column: warnings then cautions; right column: advisories
    const wc = items.filter((i) => i[1] !== 'A'), av = items.filter((i) => i[1] === 'A');
    const flash = Math.floor(num(d.simTime) * 2.5) % 2 === 0, per = 4;
    const row = (list, col) => list.slice(0, per).forEach(([m, k], i) => {
      const x = w * (0.04 + col * 0.5), y = h * (0.32 + i * 0.19);
      if (k === 'W') {
        this.font(sz); const tw = c.measureText(m).width;
        c.fillStyle = flash ? K.r : '#000'; c.fillRect(x - w * 0.012, y - h * 0.075, tw + w * 0.024, h * 0.15);
        c.strokeStyle = K.r; this.lw(0.6); c.strokeRect(x - w * 0.012, y - h * 0.075, tw + w * 0.024, h * 0.15);
        this.t(m, x, y + h * 0.005, sz, flash ? '#000' : K.r, 'left');
      } else this.t(m, x, y, sz, k === 'C' ? K.y : K.g, 'left');
    });
    row(wc, 0); row(av, 1);
    if (wc.length > per) this.t(`+${wc.length - per}`, w * 0.48, h * 0.9, 0.075 * s, K.y, 'right');
    if (av.length > per) this.t(`+${av.length - per}`, w * 0.97, h * 0.9, 0.075 * s, K.g, 'right');
    this.ln(w * 0.5, h * 0.24, w * 0.5, h * 0.94, K.faint, 0.4);
  }
}
