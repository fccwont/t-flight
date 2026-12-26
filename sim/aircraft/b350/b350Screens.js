// Electronic displays of the King Air 350 panel. The FlightGear model brings the units with their bezels, keys and knobs; the
// pictures are drawn here in the layout of the real ones: Collins EFIS-84 attitude director and horizontal situation
// indicator (the same for both pilots), the KLN 90B page and the orange digits of the radios and altimeters.
// Turning parts (horizon, compass rose, pointers, needles) move every frame in the geometry or the texture matrix; the
// canvases are only redrawn when a text changes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const W = 560, H = 476, D = Math.PI / 180, FONT = '"Arial Narrow", Arial, sans-serif';
const GN = '#3fe04f', WH = '#eef1ee', CY = '#35cfe8', MG = '#ef6ad8', YE = '#ffdc2e', OR = '#ff8b2c';
const CX = 280, CY0 = 240, PPD = 9.4; // attitude: middle of the picture, pixels per degree of pitch
const RX = 280, RY = 252, RR = 168; // rose
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), f3 = (v) => String(((Math.round(v) % 360) + 360) % 360 || 360).padStart(3, '0');
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// seven segment digits, slightly slanted
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'gfabcd', '-': 'g' };
function seg7(g, s, x, y, h, col, w = h * 0.52) {
  const t = h * 0.13, bar = { a: [0, 0, 1, 0], g: [0, 0.5, 1, 0.5], d: [0, 1, 1, 1], f: [0, 0, 0, 0.5], b: [1, 0, 1, 0.5], e: [0, 0.5, 0, 1], c: [1, 0.5, 1, 1] };
  g.save(); g.transform(1, 0, -0.09, 1, x + h * 0.09, y); g.strokeStyle = g.fillStyle = col; g.lineWidth = t; g.lineCap = 'round'; let q = 0;
  for (const ch of s) {
    if (ch === '.') { g.beginPath(); g.arc(q - w * 0.2, h, t * 0.62, 0, 7); g.fill(); q += w * 0.12; continue; }
    g.beginPath(); for (const k of SEG[ch] || '') { const [a, b, c, d] = bar[k], e = t * 0.75, vx = c - a, vy = d - b; g.moveTo(q + a * w + vx * e, b * h + vy * e * 2); g.lineTo(q + c * w - vx * e, d * h - vy * e * 2); } g.stroke(); q += w * 1.42;
  }
  g.restore();
}

export class B350Screens {
  // adi / hsi: centres of the tubes, w x h: their size (pit frame, facing aft); win: digit windows { com1: [x0, y0, x1, y1], ... }
  constructor({ parent, world, sys, fm, anim, adi, hsi, w, h, z, gps, win }) {
    Object.assign(this, { world, sys, fm, anim }); this.t = 9; this.k = -1;
    const std = (tex, o = {}) => { const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0x000000, roughness: 0.22, ...o }); world?.setupMaterial?.(m); m.userData.display = true; return m; };
    const tx = (c, mip = true) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = mip; if (!mip) t.minFilter = THREE.LinearFilter; return t; };
    const quad = (x, y, qw, qh, dz, u0, v0, u1, v1) => { const g = new THREE.PlaneGeometry(qw, qh), uv = g.attributes.uv; g.translate(x, y, z + dz); for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0); return g; };
    const add = (name, geos, mat, order) => { const m = new THREE.Mesh(mergeGeometries(geos), mat); m.name = 'b350-' + name; m.renderOrder = order; parent.add(m); this.list.push(m); return m; };
    this.list = []; this.px = w / W; // metres per picture pixel

    // horizon ball: square texture units (1 = the width of the tube), turned and shifted by the texture matrix
    this.ball = tx(this._ball()); this.ball.wrapS = this.ball.wrapT = THREE.ClampToEdgeWrapping; const a = h / w, e = 0.49; // (a little smaller than the mask in front of it)
    add('horizon', adi.map(([x, y]) => quad(x, y, w * e * 2, h * e * 2, 0, 0.5 - e, 0.5 - a * e, 0.5 + e, 0.5 + a * e)), (this.ballMat = std(this.ball)), 0);
    this.rose = tx(this._rose()); this.rose.center.set(0.5, 0.5); const r = (RR + 6) * 2 * this.px;
    add('rose', hsi.map(([x, y]) => quad(x + (RX - W / 2) * this.px, y - (RY - H / 2) * this.px, r, r, 0.0002, 0, 0, 1, 1)), (this.roseMat = std(this.rose)), 1);
    add('hsi-back', hsi.map(([x, y]) => quad(x, y, w, h, 0, 0, 0, 1, 1)), (this.backMat = std(null, { color: 0x030405 })), 0);
    this.cv = canvas(W * 2, H); this.g = this.cv.getContext('2d'); this.tex = tx(this.cv);
    add('efis', [...adi.map(([x, y]) => quad(x, y, w, h, 0.0004, 0, 0, 0.5, 1)), ...hsi.map(([x, y]) => quad(x, y, w, h, 0.0004, 0.5, 0, 1, 1))], (this.mat = std(this.tex, { transparent: true, depthWrite: false })), 2);
    // pointers: a triangle list filled every frame
    this.max = 160; const vg = new THREE.BufferGeometry(), at = (n) => { const b = new THREE.BufferAttribute(new Float32Array(this.max * 9), n); b.setUsage(THREE.DynamicDrawUsage); return b; };
    vg.setAttribute('position', at(3)); vg.setAttribute('color', at(3)); this.vec = new THREE.Mesh(vg, (this.vecMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))); this.vec.frustumCulled = false; this.vec.renderOrder = 3; this.vec.name = 'b350-pointers';
    world?.setupMaterial?.(this.vecMat); parent.add(this.vec); this.at = { adi: adi.map(([x, y]) => [x - w / 2, y + h / 2, z + 0.0006]), hsi: hsi.map(([x, y]) => [x - w / 2, y + h / 2, z + 0.0006]) };

    // GPS page and digits share one canvas
    this.dc = canvas(1024, 512); this.dg = this.dc.getContext('2d'); this.dtex = tx(this.dc);
    this.slot = { gps: [0, 0, 480, 214] }; let n = 0, q = 0;
    for (const k in win) this.slot[k] = /^baro/.test(k) ? [170 * q++, 460, 140, 50] : [n % 2 ? 768 : 512, 128 * (n++ >> 1), 250, 122];
    const G = [], put = (k, [x0, y0, x1, y1, dz = 0]) => { const [sx, sy, sw, sh] = this.slot[k]; G.push(quad((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, dz, sx / 1024, 1 - (sy + sh) / 512, (sx + sw) / 1024, 1 - sy / 512)); };
    put('gps', gps); for (const k in win) for (const b of Array.isArray(win[k][0]) ? win[k] : [win[k]]) put(k, b);
    add('digits', G, (this.dmat = std(this.dtex, { transparent: true, depthWrite: false })), 2);
  }

  // sky and ground with the pitch ladder, 1 texture unit = tube width; 60 degrees up and down
  _ball() {
    const S = 1.5, c = canvas(Math.round(W * S), Math.round(W * S * 2)), g = c.getContext('2d'); this.ballSpan = 2;
    const w = c.width, h = c.height, m = h / 2, k = (w / 1.42 / W), y = (d) => m - d * PPD * k; this.ballK = 1.42;
    g.fillStyle = '#0a58b4'; g.fillRect(0, 0, w, m); g.fillStyle = '#6a3819'; g.fillRect(0, m, w, m); g.fillStyle = WH; g.fillRect(0, m - 1.6 * k, w, 3.2 * k);
    g.strokeStyle = WH; g.lineWidth = 2.2 * k; g.font = `600 ${19 * k}px ${FONT}`; g.textBaseline = 'middle';
    for (let d = -60; d <= 60; d += 5) { if (!d || Math.abs(y(d) - m) > m) continue; const l = (d % 10 ? 24 : 52) * k; g.beginPath(); g.moveTo(w / 2 - l, y(d)); g.lineTo(w / 2 + l, y(d)); g.stroke(); if (d % 10 === 0) { g.fillStyle = WH; g.textAlign = 'left'; g.fillText(Math.abs(d), w / 2 + l + 7 * k, y(d) + 1); g.textAlign = 'right'; g.fillText(Math.abs(d), w / 2 - l - 7 * k, y(d) + 1); } }
    return c;
  }

  _rose() {
    const n = 512, c = canvas(n, n), g = c.getContext('2d'), k = n / ((RR + 6) * 2); g.fillStyle = '#030405'; g.fillRect(0, 0, n, n); g.translate(n / 2, n / 2); g.scale(k, k); g.strokeStyle = g.fillStyle = WH; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let a = 0; a < 360; a += 5) { g.save(); g.rotate(a * D); g.lineWidth = a % 10 ? 1.8 : 2.4; g.beginPath(); g.moveTo(0, -RR); g.lineTo(0, -RR + (a % 10 ? 9 : 16)); g.stroke(); if (a % 30 === 0) { g.font = `600 ${a % 90 ? 22 : 25}px ${FONT}`; g.fillText(a % 90 ? String(a / 10) : 'NESW'[a / 90], 0, -RR + 31); } g.restore(); }
    return c;
  }

  update(dt, r, dusk) {
    const live = !!this.sys.avionicsPowered && !!r, k = live ? 0.95 - 0.5 * dusk : 0;
    if (k !== this.k) { this.k = k; for (const m of [this.ballMat, this.roseMat, this.mat, this.dmat]) m.emissive.setScalar(k); this.vecMat.color.setScalar(k); }
    if (live !== this.live) { this.live = live; for (const m of [this.ballMat, this.roseMat]) m.color.setScalar(live ? 1 : 0.02); this.vec.visible = live; this.key = this.dkey = null; }
    if (!live) { if (this.key !== 'off') { this.key = 'off'; this._clear(); } return; }
    const p = clamp(r.pitch || 0, -58, 58), b = this.ball;
    // u = (rotate about the picture's middle, then shrink to the drawn part) and slide by the pitch
    const c = Math.cos((r.bank || 0) * D), s = Math.sin((r.bank || 0) * D), ku = 1 / this.ballK, kv = ku / this.ballSpan, oy = (CY0 - H / 2) / W;
    b.matrixAutoUpdate = false; b.matrix.set(ku * c, ku * s, 0.5 - ku * (0.5 * c + (0.5 - oy) * s), -kv * s, kv * c, 0.5 + kv * (0.5 * s - (0.5 - oy) * c) + ((p * PPD) / W) * kv, 0, 0, 1);
    const hd = (r.heading || 0) * D; this.rose.rotation = hd;
    this._pointers(r);
    this.t += dt; if (this.t < 0.12) return; this.t = 0;
    this._text(r); this._digits(r);
  }

  _clear() { this.g.clearRect(0, 0, W * 2, H); this.g.fillStyle = '#040506'; this.g.fillRect(0, 0, W * 2, H); this.tex.needsUpdate = true; const g = this.dg; g.clearRect(0, 0, 1024, 512); g.fillStyle = '#050706'; g.fillRect(...this.slot.gps); this.dtex.needsUpdate = true; }

  // ------------------------------------------------------------------------------------------------- moving symbols
  _pointers(r) {
    const P = this.vec.geometry.attributes.position, C = this.vec.geometry.attributes.color, px = this.px; let n = 0;
    const tri = (T, a, b, c, col) => { for (const o of this.at[T]) { if (n >= this.max * 3) return; for (const q of [a, b, c]) { P.setXYZ(n, o[0] + q[0] * px, o[1] - q[1] * px, o[2]); C.setXYZ(n++, col.r, col.g, col.b); } } };
    const line = (T, a, b, w, col) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = ((b[1] - a[1]) / l) * w * 0.5, y = (-(b[0] - a[0]) / l) * w * 0.5; tri(T, [a[0] + x, a[1] + y], [a[0] - x, a[1] - y], [b[0] + x, b[1] + y], col); tri(T, [b[0] + x, b[1] + y], [a[0] - x, a[1] - y], [b[0] - x, b[1] - y], col); };
    const K = (this.cols ||= Object.fromEntries(Object.entries({ WH, GN, CY, MG, YE, BK: '#050505' }).map(([k, v]) => [k, new THREE.Color(v)])));
    const st = this.sys.state, ap = r.ap || {}, nav = r.nav1 || {}, bank = clamp(r.bank || 0, -180, 180);
    const rotA = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [CX + x * c - y * s, CY0 + x * s + y * c]; }, rotH = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [RX + x * c - y * s, RY + x * s + y * c]; };
    // sky pointer
    const a = -bank * D; tri('adi', rotA(0, -141, a), rotA(-10, -122, a), rotA(10, -122, a), K.WH);
    // flight director: magenta V bars; the aircraft symbol (yellow) in front
    if (ap.on) {
      const fr = clamp(((this.fm.controls?.roll || 0) * 26) + 0, -30, 30) * D, fp = clamp(-(this.fm.controls?.pitch || 0) * 90, -60, 60);
      for (const s of [-1, 1]) { const q = (x, y) => { const c = Math.cos(fr), z = Math.sin(fr); return [CX + x * c - y * z, CY0 + fp + x * z + y * c]; }; tri('adi', q(0, 0), q(s * 104, 32), q(s * 104, 45), K.MG); tri('adi', q(s * 104, 32), q(s * 120, 38), q(s * 104, 45), K.MG); }
    }
    for (const s of [-1, 1]) { tri('adi', [CX, CY0], [CX + s * 88, CY0 + 44], [CX + s * 50, CY0 + 44], K.YE); line('adi', [CX + s * 128, CY0], [CX + s * 164, CY0], 6, K.YE); line('adi', [CX, CY0], [CX + s * 88, CY0 + 44], 1.6, K.BK); }
    // glide slope and localizer pointers, fast / slow
    if (nav.gsValid) { const y = CY0 - clamp(nav.gs || 0, -1.1, 1.1) * 76; tri('adi', [508, y], [526, y - 10], [526, y + 10], K.GN); tri('hsi', [508, RY - clamp(nav.gs || 0, -1.1, 1.1) * 88], [526, RY - clamp(nav.gs || 0, -1.1, 1.1) * 88 - 10], [526, RY - clamp(nav.gs || 0, -1.1, 1.1) * 88 + 10], K.GN); }
    if (nav.valid && nav.isLoc) { const x = CX + clamp(nav.cdi || 0, -1.1, 1.1) * 84; tri('adi', [x, 408], [x - 10, 426], [x + 10, 426], K.GN); }
    if ((this.fm.flap || 0) > 0.02 || (this.fm.gearPos ?? 1) > 0.5) { const y = CY0 + clamp(((r.ias || 0) - (this.sys.v?.vref ?? 109)) / 20, -1, 1) * -72; tri('adi', [58, y - 7], [70, y], [58, y + 7], K.WH); tri('adi', [58, y - 7], [46, y], [58, y + 7], K.WH); }
    // course arrow, deviation bar, to / from, heading bug, bearing to station 2
    const hd = (r.heading || 0) * D, cr = (st.nav1?.obs || 0) * D - hd, q = (x, y) => rotH(x, y, cr);
    line('hsi', q(0, -RR + 40), q(0, -66), 4, K.GN); line('hsi', q(0, 66), q(0, RR - 40), 4, K.GN); tri('hsi', q(0, -RR + 20), q(-11, -RR + 42), q(11, -RR + 42), K.GN);
    for (const x of [-76, -38, 38, 76]) { tri('hsi', q(x - 5, 0), q(x, -5), q(x + 5, 0), K.WH); tri('hsi', q(x - 5, 0), q(x + 5, 0), q(x, 5), K.WH); }
    const dv = clamp(nav.valid ? nav.cdi || 0 : 0, -1.1, 1.1) * 76; if (nav.valid) { line('hsi', q(dv, -62), q(dv, 62), 5, K.GN); const f = nav.toFrom === 'FROM' ? 1 : -1; if (!nav.isLoc) tri('hsi', q(24, f * 52), q(16, f * 36), q(32, f * 36), K.WH); }
    const hb = (st.ap?.hdgBug || 0) * D - hd, h = (x, y) => rotH(x, y, hb); for (const s of [-1, 1]) { tri('hsi', h(s * 3, -RR + 2), h(s * 14, -RR + 2), h(s * 14, -RR - 11), K.CY); tri('hsi', h(s * 3, -RR + 2), h(s * 14, -RR - 11), h(s * 9, -RR - 11), K.CY); }
    const n2 = r.nav2 || {}; if (n2.valid && !n2.isLoc && n2.radial != null) { const g = (n2.radial + 180) * D - hd, b = (x, y) => rotH(x, y, g); line('hsi', b(0, -RR + 44), b(0, -92), 2.4, K.CY); line('hsi', b(0, 92), b(0, RR - 44), 2.4, K.CY); line('hsi', b(0, -RR + 44), b(-9, -RR + 58), 2.4, K.CY); line('hsi', b(0, -RR + 44), b(9, -RR + 58), 2.4, K.CY); }
    this.vec.geometry.setDrawRange(0, n); P.needsUpdate = C.needsUpdate = true;
  }

  // ------------------------------------------------------------------------------------------------- texts and scales
  _text(r) {
    const st = this.sys.state, ap = r.ap || {}, n = r.nav1 || {}, mk = r.markers || {}, agl = r.agl || 0, dh = this.anim.dh ?? 200, src = n.isLoc ? 'LOC1' : 'VOR1';
    const L = { lat: ap.on ? { APR: src === 'LOC1' ? 'APPR' : 'APPR', REV: 'B/C', NAV: src, ROL: 'ROLL' }[ap.lateral] || ap.lateral || '' : '', ver: ap.on ? { PIT: 'PTCH', ALT: 'ALT' }[ap.vertical] || ap.vertical || '' : '', arm: (ap.armed || []).join(' '), ap: ap.on ? 'AP  YD' : '', dis: ap.disconnectAlert && Math.floor(this.time() * 3) % 2 ? 'AP DISC' : '', ra: agl < 2500 ? String(agl < 200 ? Math.round(agl / 5) * 5 : Math.round(agl / 20) * 20) : '', dh, dhOn: agl < dh && !this.fm.onGround, mk: mk.outer ? 'OM' : mk.middle ? 'MM' : mk.inner ? 'IM' : '', gs: !!n.gsValid, loc: !!(n.valid && n.isLoc) };
    const S = { crs: f3(st.nav1?.obs || 0), hdg: f3(r.heading || 0), bug: f3(st.ap?.hdgBug || 0), src, id: n.valid ? n.ident || n.id || '' : '', nm: n.valid && n.dme != null ? n.dme.toFixed(n.dme < 100 ? 1 : 0) : '--.-', kt: String(Math.round(r.gs || 0)), brg: r.nav2?.valid && !r.nav2.isLoc ? 'VOR2' : '', flag: !n.valid };
    const key = JSON.stringify([L, S]); if (key === this.key) return; this.key = key;
    const g = this.g, T = (s, x, y, z, c, al = 'left', w = 600) => { g.fillStyle = c; g.font = `${w} ${z}px ${FONT}`; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(s, x, y); };
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W * 2, H);
    // ---- attitude: black surround with a window for the ball
    g.fillStyle = '#030405'; g.beginPath(); g.rect(0, 0, W, H); g.roundRect(86, 70, 388, 330, 74); g.fill('evenodd');
    g.save(); g.translate(CX, CY0); g.strokeStyle = g.fillStyle = WH; g.lineWidth = 2.6; // roll scale
    for (const d of [-60, -30, -20, -10, 10, 20, 30, 60]) { g.save(); g.rotate(d * D); g.beginPath(); g.moveTo(0, -144); g.lineTo(0, Math.abs(d) >= 30 ? -165 : -157); g.stroke(); g.restore(); }
    for (const d of [-45, 0, 45]) { g.save(); g.rotate(d * D); g.beginPath(); const e = d ? 6 : 10; g.moveTo(0, -144); g.lineTo(-e, -144 - e * 1.5); g.lineTo(e, -144 - e * 1.5); g.closePath(); if (d) g.stroke(); else g.fill(); g.restore(); }
    g.restore();
    const dot = (x, y) => { g.strokeStyle = WH; g.lineWidth = 2.4; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.stroke(); };
    T('F', 58, CY0 - 96, 22, WH, 'center'); T('S', 58, CY0 + 96, 22, WH, 'center'); for (const d of [-72, -36, 36, 72]) dot(58, CY0 + d); g.strokeStyle = WH; g.beginPath(); g.moveTo(46, CY0); g.lineTo(70, CY0); g.stroke();
    if (L.gs) { for (const d of [-76, -38, 38, 76]) dot(500, CY0 + d); g.beginPath(); g.moveTo(490, CY0); g.lineTo(510, CY0); g.stroke(); T('GS', 500, CY0 - 104, 18, WH, 'center'); }
    if (L.loc) { for (const d of [-84, -42, 42, 84]) dot(CX + d, 418); g.beginPath(); g.moveTo(CX, 408); g.lineTo(CX, 428); g.stroke(); }
    T(L.lat, 60, 30, 27, GN); T(L.ver, W - 60, 30, 27, GN, 'right'); T(L.arm, 60, 57, 20, WH); T(L.dis || L.ap, CX, 30, 24, L.dis ? '#ff4a35' : GN, 'center');
    T('DH', 60, 440, 21, CY); T(String(L.dh), 92, 440, 25, CY); if (L.ra) { T(L.ra, W - 60, 440, 28, L.dhOn ? YE : GN, 'right'); T('RA', W - 134, 440, 19, WH, 'right'); } if (L.dhOn) T('DH', CX + 118, 380, 30, YE, 'center');
    if (L.mk) { const c = { OM: '#2aa6ff', MM: '#ffb52a', IM: WH }[L.mk]; g.fillStyle = c; g.fillRect(W - 86, 384, 52, 30); T(L.mk, W - 60, 400, 23, '#04080c', 'center', 700); }
    // ---- horizontal situation
    g.translate(W, 0); g.strokeStyle = WH; g.lineWidth = 2.6;
    for (const d of [45, 90, 135, 180, 225, 270, 315]) { g.save(); g.translate(RX, RY); g.rotate(d * D); g.beginPath(); g.moveTo(0, -RR - 4); if (d % 90) { g.lineTo(-6, -RR - 15); g.lineTo(6, -RR - 15); g.closePath(); } else g.lineTo(0, -RR - 16); g.stroke(); g.restore(); }
    g.fillStyle = WH; g.beginPath(); g.moveTo(RX, RY - RR + 1); g.lineTo(RX - 11, RY - RR - 18); g.lineTo(RX + 11, RY - RR - 18); g.fill();
    g.strokeStyle = WH; g.lineWidth = 3.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(RX, RY - 17); g.lineTo(RX, RY + 19); g.moveTo(RX - 17, RY); g.lineTo(RX + 17, RY); g.moveTo(RX - 8, RY + 15); g.lineTo(RX + 8, RY + 15); g.stroke(); g.lineCap = 'butt';
    if (L.gs) { for (const d of [-88, -44, 44, 88]) { g.save(); g.translate(500, RY + d); g.rotate(Math.PI / 4); g.strokeRect(-4.5, -4.5, 9, 9); g.restore(); } g.beginPath(); g.moveTo(490, RY); g.lineTo(510, RY); g.stroke(); }
    T(S.hdg, RX, 26, 30, WH, 'center'); g.strokeStyle = WH; g.lineWidth = 2; g.strokeRect(RX - 34, 8, 68, 36);
    T(S.src, 56, 32, 24, GN); T(S.id, 120, 32, 21, WH); T(S.nm, 34, 62, 26, WH); T('NM', 96, 63, 17, WH);
    T('GSPD', W - 112, 32, 17, WH, 'right'); T(S.kt, W - 58, 32, 26, WH, 'right'); if (S.brg) T(S.brg, W - 34, 62, 20, CY, 'right');
    T('CRS', W - 114, 441, 18, WH, 'right'); T(S.crs, W - 58, 440, 28, GN, 'right'); T('HDG', 56, 441, 18, WH); T(S.bug, 98, 440, 28, CY);
    if (S.flag) { g.strokeStyle = '#ff3b2a'; g.lineWidth = 2; g.strokeRect(RX - 74, RY + 74, 44, 24); T('NAV', RX - 52, RY + 87, 18, '#ff3b2a', 'center'); }
    g.setTransform(1, 0, 0, 1, 0, 0); this.tex.needsUpdate = true;
  }

  time() { return performance.now() / 1000; }

  // ------------------------------------------------------------------------------------------- GPS page, radio digits
  _digits(r) {
    const st = this.sys.state, p = r.gps || {}, f = (o, d) => (o?.active ?? 0).toFixed(d) + '|' + (o?.standby ?? 0).toFixed(d), sq = st.xpdr?.mode || 'OFF', X = this.anim, in2 = (st.altimeter?.baro || 29.92);
    const v = { com1: f(st.com1, 3), com2: f(st.com2, 3), nav1: f(st.nav1, 2), nav2: f(st.nav2, 2), adf: `${Math.round(st.adf?.active || 0)}|${Math.round(st.adf?.standby || 0)}`, atc: sq === 'OFF' ? '|' : `${st.xpdr.code}|${r.xpdr?.ident ? 'IDENT' : { SBY: 'STBY', ON: 'ON', ALT: 'ALT' }[sq] || sq}`, baroMb: String(Math.round(in2 * 33.8639)), baroIn: in2.toFixed(2),
      gps: [p.id, p.name, p.dist?.toFixed(p.dist < 100 ? 1 : 0), p.brg == null ? '' : f3(p.brg), p.eteText, Math.round(r.gs || 0), f3(r.track || 0), X.gpsPage || 0, Math.round((X.gpsDim ?? 1) * 10)].join('|') };
    const key = JSON.stringify(v); if (key === this.dkey) return; const old = this.dkey ? this.dval : {}; this.dkey = key; this.dval = v; const g = this.dg;
    for (const k in this.slot) {
      if (v[k] === old[k]) continue; const [x, y, w, h] = this.slot[k]; g.clearRect(x, y, w, h); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y);
      if (k === 'gps') this._gps(g, w, h, p, r); else if (/^baro/.test(k)) seg7(g, v[k], w - 14 - (v[k].replace('.', '').length * 0.739 + (v[k].includes('.') ? 0.06 : 0)) * 34, 8, 34, OR);
      else { const [a, b] = v[k].split('|'); seg7(g, a, 10, 21, 36, OR); if (/^[A-Z]/.test(b)) { g.fillStyle = OR; g.font = `600 33px ${FONT}`; g.textBaseline = 'top'; g.fillText(b, 12, 74); } else seg7(g, b, 10, 72, 36, OR); }
      g.restore();
    }
    this.dtex.needsUpdate = true;
  }

  // KLN 90B: left page NAV 1, right page the nearest airport, status line
  _gps(g, w, h, p, r) {
    const c = `rgb(${[60, 235, 90].map((q) => Math.round(q * (0.25 + 0.75 * (this.anim.gpsDim ?? 1)))).join()})`, T = (s, x, y, al = 'left') => { g.textAlign = al; g.fillText(s, x, y); };
    g.fillStyle = '#04120a'; g.fillRect(0, 0, w, h); g.fillStyle = g.strokeStyle = c; g.font = '600 25px Consolas, "Courier New", monospace'; g.textBaseline = 'middle'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(w / 2, 6); g.lineTo(w / 2, h - 38); g.moveTo(4, h - 37); g.lineTo(w - 4, h - 37); g.stroke();
    const ok = p.valid, id = ok ? String(p.id).toUpperCase().slice(0, 5) : '-----', L = w / 2 - 12, R = w / 2 + 12;
    T(`>${id}`, 12, 22); T(ok ? `${f3(p.brg)}°` : '---°', L, 22, 'right'); T('DIS', 12, 54); T(ok ? `${p.dist.toFixed(p.dist < 100 ? 1 : 0)}NM` : '--.-NM', L, 54, 'right'); T('GS', 12, 86); T(`${Math.round(r.gs || 0)}KT`, L, 86, 'right'); T('ETE', 12, 118); T(ok ? p.eteText : '--:--', L, 118, 'right'); T('TK', 12, 150); T(`${f3(r.track || 0)}°`, L, 150, 'right');
    T('NEAR', R, 22); T('APT', w - 12, 22, 'right'); T(id, R, 54); const nm = ok ? String(p.name || '').toUpperCase().replace(/İ/g, 'I').replace(/Ş/g, 'S').replace(/Ğ/g, 'G').replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C') : ''; T(nm.slice(0, 15), R, 86); T(nm.slice(15, 30), R, 118);
    T('NAV 1', 12, h - 18); T('ENR-LEG', w / 2, h - 18, 'center'); T('APT 1', w - 12, h - 18, 'right');
  }
}
