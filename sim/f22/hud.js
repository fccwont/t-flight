// Head-up display, drawn on a small 2D canvas that lies over the combiner glass. Symbols after the standard set of the US
// Air Force (MIL-STD-1787), which the F-22 uses: airspeed and altitude as round dials of ten dots with the digits in the
// middle, vertical speed as an arc round the altitude dial, heading scale on top, waterline "W", flight path marker,
// 5 degree ladder (dashed and canted below the horizon), bank scale at the bottom, gear-down AoA bracket.
//  - every point is given in degrees on the glass and projected exactly: the symbols lean and shrink with the glass when
//    the pilot turns his head, and the ladder lies on the real horizon
//  - cockpit view: cut off at the outline of the real combiner (s.glass); other jets and outside views: a plain field
//  - letters: stroke font (vfont.js), never thinner or smaller than what can be read on the screen
//  - other aircraft: s.style 'us' | 'navy' | 'ru' (hudstyles.js), s.scale = size of the letters
import * as THREE from 'three';
import { glyph, norm, textW, ADV } from './vfont.js';
import { places, american, russian } from './hudstyles.js';

const DEG = Math.PI / 180, T1 = Math.tan(DEG); // one degree near the middle of the glass, as a tangent
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), pad = (n, k) => String(n).padStart(k, '0');
const wrap = (d) => ((d % 360) + 540) % 360 - 180;

// outline of a combiner glass as seen from the eye: convex hull of its corners, relative to the eye (axes of `group`)
export function glassOutline(mesh, group, eye) {
  mesh.updateWorldMatrix(true, false); group.updateWorldMatrix(true, false);
  const M = group.matrixWorld.clone().invert().multiply(mesh.matrixWorld), P = mesh.geometry.attributes.position, pts = [], v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M).sub(eye); if (v.z < -0.05) pts.push([v.x / -v.z, v.y / -v.z, v.x, v.y, v.z]); }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (L) => { const h = []; for (const p of L) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], p) <= 1e-7) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(pts), ...half(pts.slice().reverse())].map((p) => new THREE.Vector3(p[2], p[3], p[4]));
}

export class JetHud {
  constructor(canvas) {
    this.cv = canvas; this.g = canvas.getContext('2d', { willReadFrequently: false }); this.vcam = new THREE.PerspectiveCamera(46, 1, 1, 100000);
    this.blink = 0; this.brightness = 1; this.q = new THREE.Quaternion(); this.X = this.Y = 0; this.x0 = this.y0 = 0;
    Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', right: 'auto', bottom: 'auto', width: 'auto', height: 'auto', pointerEvents: 'none', transformOrigin: '0 0' });
  }

  // ---------- projection: a frame = direction o + a * right + b * up, all taken into clip space once ----------
  _clip(d, F, i) {
    const v = this.V, p = this.Pm, x = v[0] * d.x + v[4] * d.y + v[8] * d.z, y = v[1] * d.x + v[5] * d.y + v[9] * d.z, z = v[2] * d.x + v[6] * d.y + v[10] * d.z;
    F[i] = p[0] * x + p[8] * z; F[i + 1] = p[5] * y + p[9] * z; F[i + 2] = -z;
  }
  _frame(o, r, u, F = new Float64Array(9)) { this._clip(o, F, 0); this._clip(r, F, 3); this._clip(u, F, 6); return F; }
  _at(F, a, b) { // a right, b up (degrees) -> this.X / this.Y on the canvas
    a *= T1; b *= T1; const w = F[2] + a * F[5] + b * F[8]; if (w < 1e-3) return false;
    this.X = ((F[0] + a * F[3] + b * F[6]) / w + 1) * 0.5 * this.W - this.x0; this.Y = (1 - (F[1] + a * F[4] + b * F[7]) / w) * 0.5 * this.H - this.y0; return true;
  }
  poly(p, F, ...ab) { let on = false; for (let i = 0; i < ab.length; i += 2) { if (!this._at(F, ab[i], ab[i + 1])) { on = false; continue; } on ? p.lineTo(this.X, this.Y) : p.moveTo(this.X, this.Y); on = true; } }
  arc(p, F, a, b, r, t0 = 0, t1 = 360, n = 0) { n ||= Math.max(6, Math.ceil(Math.abs(t1 - t0) / 13)); for (let i = 0; i <= n; i++) { const t = (t0 + (t1 - t0) * i / n) * DEG; if (!this._at(F, a + Math.sin(t) * r, b + Math.cos(t) * r)) return; i ? p.lineTo(this.X, this.Y) : p.moveTo(this.X, this.Y); } } // clock angles
  dot(p, F, a, b, r) { if (this._at(F, a, b)) { p.moveTo(this.X + r, this.Y); p.arc(this.X, this.Y, r, 0, 6.2832); } }
  dash(p, F, a0, b0, a1, b1, on, off) { const L = Math.hypot(a1 - a0, b1 - b0), ux = (a1 - a0) / L, uy = (b1 - b0) / L; for (let d = 0; d < L - 0.02; d += on + off) { const e = Math.min(L, d + on); this.poly(p, F, a0 + ux * d, b0 + uy * d, a0 + ux * e, b0 + uy * e); } }
  text(p, F, s, a, b, h, al = 'left') {
    s = norm(s); const k = h / 6; let x = al === 'left' ? a : al === 'right' ? a - textW(s, h) : a - textW(s, h) / 2; const y = b + h / 2;
    for (const ch of s) { const g = glyph(ch); if (g) for (const l of g) for (let i = 0; i < l.length; i++) { if (!this._at(F, x + l[i][0] * k, y - l[i][1] * k)) return; i ? p.lineTo(this.X, this.Y) : p.moveTo(this.X, this.Y); } x += ADV * k; }
  }

  _hide() { this.box = null; if (!this.off) { this.off = true; this.cv.style.display = 'none'; } }

  /**
   * s: { camera, inside, q:[x,y,z,w] body->world, pos:[x,y,z], eye: Vector3 (body), glass: [Vector3] | null, velWorld:[x,y,z], airBody:[x,y,z],
   *      cas, mach, alt (ft), ralt (ft|null), vs (fpm), heading, pitch, bank (deg), g, maxG, alpha, throttle, ab, n2, fuel (lb), night,
   *      gearDown, gearTransit, hook, speedbrake, parking, onGround, warn: [...], carrier: { brg, dist (nm), label, icls:{lat, gs} | null,
   *      ball: -1..1 | null, bar }, ap: { on, at, alt, hdg, spd }, wpn: { name, n } | null, breakX, info, style, scale, fpm }
   */
  draw(s, dt) {
    if (!s || s.hidden || (s.inside && s.off)) { this._hide(); return; } // (off: the glass is folded away)
    this.blink = (this.blink + dt) % 1;
    const dpr = (this.dpr = Math.min(devicePixelRatio || 1, 2)), W = (this.W = innerWidth * dpr), H = (this.H = innerHeight * dpr), q = this.q.set(s.q[0], s.q[1], s.q[2], s.q[3]);
    let cam = s.camera; if (!s.inside) { cam = this.vcam; cam.aspect = W / H; cam.quaternion.copy(q); cam.updateProjectionMatrix(); } // outside: a compact display in the middle of the screen
    cam.updateMatrixWorld(true); this.V = cam.matrixWorldInverse.elements; this.Pm = cam.projectionMatrix.elements; this.x0 = this.y0 = 0;
    const vec = (x, y, z) => new THREE.Vector3(x, y, z), B = this._frame(vec(0, 0, -1).applyQuaternion(q), vec(1, 0, 0).applyQuaternion(q), vec(0, 1, 0).applyQuaternion(q)); // B: fixed to the jet, (0, 0) = where the nose points

    // ---------- field: outline of the glass, or a plain box ----------
    const R = []; let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9, top = -99, bot = 99;
    const glass = s.inside && s.glass?.length > 2 ? s.glass : null;
    if (glass) {
      const off = vec(s.pos[0], s.pos[1], s.pos[2]).sub(cam.position).applyQuaternion(q.clone().invert()).add(s.eye), low = -(s.glassLow ?? 90) * T1, L = []; // the head moves a little: off = eye point against the camera
      for (const p of glass) { const x = p.x + off.x, y = p.y + off.y, z = -(p.z + off.z); if (z < 0.05) return this._hide(); L.push([x / z, y / z]); }
      for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if (a[1] >= low) R.push(a); if ((a[1] < low) !== (b[1] < low)) { const t = (low - a[1]) / (b[1] - a[1]); R.push([a[0] + (b[0] - a[0]) * t, low]); } }
    } else { const w = 13 * T1, u = 8.5 * T1, d = -12.5 * T1; R.push([-w, d], [w, d], [w, u], [-w, u]); }
    const E = [];
    for (const [a, b] of R) { if (!this._at(B, a / T1, b / T1)) return this._hide(); E.push([this.X, this.Y]); bx0 = Math.min(bx0, this.X); bx1 = Math.max(bx1, this.X); by0 = Math.min(by0, this.Y); by1 = Math.max(by1, this.Y); top = Math.max(top, b / T1); bot = Math.min(bot, b / T1); }
    bx0 = Math.max(0, Math.floor(bx0 - 2)); by0 = Math.max(0, Math.floor(by0 - 2)); bx1 = Math.min(W, Math.ceil(bx1 + 2)); by1 = Math.min(H, Math.ceil(by1 + 2)); if (bx1 - bx0 < 12 || by1 - by0 < 12) return this._hide();
    this.box = glass ? [bx0 / W, by0 / H, bx1 / W, by1 / H] : null; // (where the glass is on the screen: other labels keep out)

    // ---------- the canvas covers the glass only ----------
    const cv = this.cv, g = this.g, nw = Math.min(Math.ceil(W), Math.ceil((bx1 - bx0) / 48) * 48), nh = Math.min(Math.ceil(H), Math.ceil((by1 - by0) / 48) * 48);
    if (cv.width < nw || cv.height < nh || cv.width > nw + 200 || cv.height > nh + 200) { cv.width = nw; cv.height = nh; cv.style.width = nw / dpr + 'px'; cv.style.height = nh / dpr + 'px'; }
    if (this.off !== false) { this.off = false; cv.style.display = 'block'; }
    const mv = `translate(${bx0 / dpr}px,${by0 / dpr}px)`; if (mv !== this.mv) cv.style.transform = this.mv = mv; this.x0 = bx0; this.y0 = by0;
    this._at(B, 0, 0); const ox = this.X, oy = this.Y; this._at(B, 0, 1); const ppd = Math.max(4, Math.hypot(this.X - ox, this.Y - oy)); this.ppd = ppd; // pixels per degree

    // ---------- sizes: letters at least ~10 px high ----------
    const style = s.style || '', viper = style === 'viper', t = (viper ? clamp((9.2 * dpr) / ppd, 0.5, 0.84) : clamp((9.8 * dpr) / ppd, 0.56, glass ? 0.95 : 0.8)) * (s.scale || 1), lh = t * 1.36, r = Math.max(1.7, t * 2.3), dy = viper ? (top > 6 ? 0 : -4.2) : style ? (top > 6 ? 0 : -1.4) : top > 6 ? -0.4 : -2.3;
    const halfAt = (b) => { const y = b * T1; let m = 0; for (let i = 0; i < R.length; i++) { const p = R[i], n = R[(i + 1) % R.length]; if ((p[1] < y) !== (n[1] < y)) m = Math.max(m, Math.abs(p[0] + (n[0] - p[0]) * (y - p[1]) / (n[1] - p[1]))); } return m / T1; }; // half width of the glass at a height
    const P = style ? places(style, halfAt, t, dy) : null, dx = P ? P.w - 0.6 : Math.min(8.4, Math.min(halfAt(dy + r * 0.8), halfAt(dy - r * 0.8)) - r - 0.45), inner = P ? P.inner : dx - r - 0.4, yh = viper ? (top > 6 ? 6 : s.gearDown && !s.onGround ? -0.5 : top - 0.1) : Math.min(top - 2.5, style ? 6 : 5), lw = Math.max((viper ? 1 : 1.25) * dpr, ppd * 0.062);
    const N = new Path2D(), D = new Path2D(), S = new Path2D(), Bo = new Path2D(), F = new Path2D(); // lines, ladder, thick lines, dots

    // ---------- flight path marker ----------
    const vb = s.airBody, sp = Math.hypot(vb[0], vb[1], vb[2]); let fa = 0, fb = 0, lim = false;
    if (sp > 15 && !s.onGround && vb[2] < -1) { fa = vb[0] / -vb[2] / T1; fb = vb[1] / -vb[2] / T1; const la = Math.max(1.4, inner - 0.7), lo = Math.max(bot + 1.1, -14), hi = yh - 0.9, a = clamp(fa, -la, la), b = clamp(fb, lo, hi); lim = Math.abs(a - fa) + Math.abs(b - fb) > 0.05; fa = a; fb = b; }
    if (style === 'ru' && s.fpm !== true && !s.gearDown) lim = true; // (Russian display: the marker only for the landing, unless it is a modern one)
    if ((!lim || (this.blink < 0.72 && style !== 'ru'))) { const k = 0.4; this.arc(N, B, fa, fb, k, 0, 360, 20); this.poly(N, B, fa - k, fb, fa - 1.25, fb); this.poly(N, B, fa + k, fb, fa + 1.25, fb); this.poly(N, B, fa, fb + k, fa, fb + 0.92); }
    // ---------- waterline ----------
    if (style === 'us' || (viper && (top > 6 || yh > 0))) { this.poly(N, B, -0.75, 0, 0.75, 0); this.poly(N, B, 0, -0.75, 0, 0.75); } else if (style !== 'ru' && !viper) this.poly(N, B, -1.05, 0, -0.52, 0, -0.26, -0.45, 0, 0, 0.26, -0.45, 0.52, 0, 1.05, 0); // (F-15: gun cross)

    // ---------- pitch ladder on the real horizon, centred on the track ----------
    const vw = s.velWorld, hv = Math.hypot(vw[0], vw[2]), hr = s.heading * DEG, trk = !s.onGround && hv > 25 ? Math.atan2(vw[0], -vw[2]) : hr;
    const fw = vec(Math.sin(trk), 0, -Math.cos(trk)), rt = vec(Math.cos(trk), 0, Math.sin(trk)), o = vec(0, 0, 0), u = vec(0, 0, 0), LF = (this.LF ||= new Float64Array(9));
    const lowBar = viper ? bot + (s.gearDown && !s.onGround ? 0.8 : this.mid ? 4.6 : 7) : s.gearDown && s.carrier?.icls ? bot + 0.6 : Math.max(bot + 0.6, (top > 6 ? -3 : -4.6) - 4); // the bank scale needs the place below
    const iq = q.clone().invert(), gap = 1.1, tl = t * (style ? 0.74 : 0.86), end = style ? Math.max(1.75, Math.min(4.2, inner - textW('10', tl) - 0.25)) : Math.max(2.1, Math.min(4.2, inner - textW('10', t) - 0.3));
    for (let p = -90; p <= 90; p += 5) {
      if (style === 'ru' && (p || !s.fpm)) continue; // (only the horizon, and only on the wide modern display)
      if (Math.abs(p - s.pitch) > 24) continue; const c = Math.cos(p * DEG), n = Math.sin(p * DEG); o.set(fw.x * c, n, fw.z * c); if (p) { u.copy(o).applyQuaternion(iq); const e = u.y / -u.z / T1; if (u.z > -0.2 || e > yh - 1.2 || e < lowBar) continue; } // whole bars only
      u.set(-fw.x * n, c, -fw.z * n); this._frame(o, rt, u, LF);
      if (p === 0) { this.poly(D, LF, -inner - 9, 0, -gap, 0); this.poly(D, LF, gap, 0, inner + 9, 0); continue; }
      if (Math.abs(p) === 90) { this.arc(D, LF, 0, 0, 0.8, 0, 360, 20); if (p < 0) { this.poly(D, LF, -0.8, 0, 0.8, 0); this.poly(D, LF, 0, -0.8, 0, 0.8); } continue; }
      const cant = p < 0 ? Math.tan((p / 2) * DEG) * (end - gap) : 0, tk = p > 0 ? -0.42 : 0.42, txt = String(Math.abs(p));
      for (const m of [-1, 1]) {
        if (p > 0) this.poly(D, LF, gap * m, 0, end * m, 0, end * m, tk); else { this.dash(D, LF, gap * m, 0, end * m, -cant, (end - gap) / 3.6, (end - gap) / 7.8); this.poly(D, LF, gap * m, 0, gap * m, tk); }
        this.text(D, LF, txt, (end + 0.22) * m, p > 0 ? -0.1 : -cant, tl, m < 0 ? 'right' : 'left');
      }
    }

    const C = s.carrier, ic = C?.icls, app = s.gearDown && !s.onGround, ball = C?.ball != null && app; let y;
    if (P) { const K = { s, B, N, Bo, F, t, lh, dy, top, bot, yh, half: halfAt, P, fb }; style === 'ru' ? russian(this, K) : american(this, K, style === 'navy'); }
    else {
    // ---------- dials: ten dots, pointer, digits ----------
    const dots = Math.max(1.1 * dpr, ppd * 0.085), dial = (x, frac) => {
      for (let i = 0; i < 10; i++) { const a = i * 36 * DEG; this.dot(F, B, x + Math.sin(a) * r, dy + Math.cos(a) * r, i ? dots : dots * 1.5); }
      const a = frac * 360 * DEG, sx = Math.sin(a), cy = Math.cos(a); this.poly(Bo, B, x + sx * r * 0.7, dy + cy * r * 0.7, x + sx * r * 0.95, dy + cy * r * 0.95);
    };
    const cas = Math.max(0, Math.round(s.cas)), alt = Math.max(0, Math.round(s.alt / 10) * 10), th = Math.floor(alt / 1000), hu = pad(alt % 1000, 3);
    dial(-dx, (Math.max(0, s.cas) % 100) / 100); this.text(N, B, cas, -dx, dy, t, 'center');
    dial(dx, (Math.max(0, s.alt) % 1000) / 1000);
    if (th) { const w1 = textW(th, t * 1.05), w2 = textW(hu, t * 0.8), x = dx - (w1 + w2 + t * 0.2) / 2; this.text(N, B, th, x, dy, t * 1.05); this.text(N, B, hu, x + w1 + t * 0.2, dy - t * 0.12, t * 0.8); } else this.text(N, B, alt, dx, dy, t, 'center');
    // vertical speed: arc from the nine o'clock dot, clockwise = climb, a quarter turn = 2000 ft/min
    const vv = clamp(s.vs / 2000, -1.5, 1.5) * 90, rv = r + 0.42; this.poly(N, B, dx - rv - 0.32, dy, dx - rv + 0.12, dy);
    if (Math.abs(vv) > 2) { this.arc(Bo, B, dx, dy, rv, 270, 270 + vv); const a = (270 + vv) * DEG, d = Math.sign(vv) * 9 * DEG; this.poly(Bo, B, dx + Math.sin(a - d) * (rv - 0.3), dy + Math.cos(a - d) * (rv - 0.3), dx + Math.sin(a) * rv, dy + Math.cos(a) * rv, dx + Math.sin(a - d) * (rv + 0.3), dy + Math.cos(a - d) * (rv + 0.3)); }
    if (s.ap?.on || s.ap?.at) { const y = dy + r + 0.25 + t * 0.6; if (s.ap.at) this.text(N, B, Math.round(s.ap.spd), -dx, y, t * 0.82, 'center'); if (s.ap.on) this.text(N, B, Math.round(s.ap.alt), dx, y, t * 0.82, 'center'); } // values the autopilot holds

    }
    // ---------- heading scale ----------
    if (style !== 'ru' && !viper) {
    const kh = 0.34, half = Math.min(inner + 0.2, 4.6), hb = yh + 0.62 + t * 0.62; this.poly(N, B, -half, yh, half, yh);
    for (let d = Math.ceil((s.heading - half / kh) / 5) * 5; d <= s.heading + half / kh; d += 5) { const x = (d - s.heading) * kh, ten = d % 10 === 0; this.poly(N, B, x, yh, x, yh + (ten ? 0.5 : 0.28)); if (ten && Math.abs(x) > t * 2.55 && Math.abs(x) < half - 0.35) this.text(N, B, pad((((d / 10) % 36) + 36) % 36, 2), x, hb, t * 0.82, 'center'); }
    { const w = textW('000', t) / 2 + 0.28, h = t * 0.5 + 0.24; this.poly(N, B, -w, hb - h, w, hb - h, w, hb + h, -w, hb + h, -w, hb - h); this.text(N, B, pad(Math.round(((s.heading % 360) + 360) % 360) % 360, 3), 0, hb, t, 'center'); }
    if (s.carrier?.brg != null) { const d = wrap(s.carrier.brg - s.heading) * kh, x = clamp(d, -half, half); this.poly(Bo, B, x - 0.32, yh - 0.55, x, yh - 0.1, x + 0.32, yh - 0.55); if (x !== d) this.poly(Bo, B, x - Math.sign(d) * 0.32, yh - 0.55, x + Math.sign(d) * 0.32, yh - 0.55); }
    }

    // ---------- blocks under the dials ----------
    if (!P) {
    y = dy - r - 0.3 - t * 0.7; const row = (a, b) => { const e = Math.min(dx + r * 0.92, Math.min(halfAt(y + t / 2), halfAt(y - t / 2)) - 0.4); if (a) this.text(N, B, a, -e, y, t * 0.92); if (b) this.text(N, B, b, e, y, t * 0.92, 'right'); y -= lh; }, m2 = (v) => (v < 1 ? v.toFixed(2).slice(1) : v.toFixed(2));
    const st = []; if (s.gearTransit) st.push('GEAR'); if (s.hook) st.push('HOOK'); if (s.speedbrake > 0.05) st.push('SB'); if (s.parking) st.push('BRK'); if (C?.bar) st.push('BAR');
    row(`M${s.mach < 1 ? '0' : ''}${m2(s.mach)}`, s.ralt != null && s.ralt < 5000 ? `R${Math.round(s.ralt / 10) * 10}` : null);
    row(`G${s.g.toFixed(1)}`, C?.dist != null ? `${C.dist < 100 ? C.dist.toFixed(1) : Math.round(C.dist)}` : null);
    row(`α${s.alpha.toFixed(1)}`, C?.dist != null ? String(C.label || 'CVN').slice(0, 6) : null);
    row(s.maxG > 2 ? `X${s.maxG.toFixed(1)}` : null, st[0]); if (st[1]) row(null, st[1]);
    y = Math.max(bot + 1.5 + lh, -11.4); const w = !ball && s.wpn;
    row(`F${(s.fuel / 1000).toFixed(1)}`, w ? w.name : null); row(s.ab > 0.01 ? `AB${Math.max(1, Math.ceil(s.ab * 5))}` : `${Math.round(s.n2)}%`, w ? String(w.n) : null);
    }

    // ---------- bank scale ----------
    if (!P || style === 'navy') {
    const cb = top > 6 ? -3 : -4.6, rb = 6.2, bk = clamp(s.bank, -55, 55); if (!(app && ic)) for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const c = (180 - a) * DEG, l = a % 30 === 0 ? 0.62 : 0.36; this.poly(N, B, Math.sin(c) * rb, cb + Math.cos(c) * rb, Math.sin(c) * (rb + l), cb + Math.cos(c) * (rb + l)); }
    { const c = (180 + bk) * DEG, e = 3 * DEG, a = rb - 0.08, i = rb - 0.72; if (!(app && ic) && (Math.abs(s.bank) < 55 || this.blink < 0.6)) this.poly(N, B, Math.sin(c) * a, cb + Math.cos(c) * a, Math.sin(c + e) * i, cb + Math.cos(c + e) * i, Math.sin(c - e) * i, cb + Math.cos(c - e) * i, Math.sin(c) * a, cb + Math.cos(c) * a); }
    }

    // ---------- landing: AoA bracket at the marker, ILS needles through it, ball ----------
    if (app) {
      const b = fb + clamp(s.alpha - (s.onSpeed ?? 13), -5, 5), a = fa - 1.75; this.poly(N, B, a + 0.45, b + 2, a, b + 2, a, b - 2, a + 0.45, b - 2); this.poly(N, B, a, b, a + 0.3, b);
      if (ic) { const k = 2.6, x = fa + clamp(ic.lat, -1, 1) * k, z = fb + clamp(-ic.gs, -1, 1) * k; this.poly(S, B, x, fb - k, x, fb + k); this.poly(S, B, fa - k, z, fa + k, z); }
      if (ball) { const c = 0.42, X = dx, Y0 = Math.max(bot + 3.1, -11.6), v = clamp(C.ball, -1, 1); this.poly(N, B, X - c, Y0 - 5 * c, X + c, Y0 - 5 * c, X + c, Y0 + 5 * c, X - c, Y0 + 5 * c, X - c, Y0 - 5 * c); this.poly(Bo, B, X - 4 * c, Y0, X - 1.5 * c, Y0); this.poly(Bo, B, X + 1.5 * c, Y0, X + 4 * c, Y0); if (v > -0.85 || this.blink < 0.5) this.dot(F, B, X, Y0 + v * 4.2 * c, c * 0.72 * ppd); }
    }

    // ---------- status, messages, warnings ----------
    if (s.info) this.text(N, B, s.info.split('·')[0].trim(), 0, Math.max(bot + 0.6 + t, -13), t * 0.92, 'center');
    if (this.blink < dt) this.turn = (this.turn || 0) + 1; // once a second
    if (s.warn?.length && this.blink < 0.65) { // low glass (F-117): one warning at a time, between the lines on the left and the fuel at the bottom
      const y0 = top > 6 ? -6.2 : -4.2, yb = bot + 0.75 + t * 0.5 + lh * 1.2, low = s.style && y0 < yb, w = low ? [s.warn[this.turn % s.warn.length]] : s.warn.slice(0, 2), y = low ? yb : y0; w.forEach((m, i) => this.text(Bo, B, m, 0, y - i * lh * 1.35, t * (low ? 1.1 : 1.3), 'center'));
    }
    if (s.breakX && this.blink < 0.5) { this.poly(Bo, B, -5, -8, 5, 2); this.poly(Bo, B, -5, 2, 5, -8); }

    // ---------- paint: a faint wide stroke (night: glow of the tube, day: edge), then the line itself ----------
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.save(); g.lineCap = g.lineJoin = 'round';
    g.beginPath(); E.forEach(([x, z], i) => (i ? g.lineTo(x - bx0, z - by0) : g.moveTo(x - bx0, z - by0))); g.closePath(); g.clip();
    const k = clamp(this.brightness, 0.15, 1), core = s.night ? `rgba(84,232,112,${0.88 * k})` : `rgba(92,255,112,${k})`, halo = s.night ? `rgba(60,255,100,${0.1 * k})` : `rgba(0,46,14,${0.34 * k})`; // by day the lines get a dark edge (else they drown in a bright sky)
    g.fillStyle = core; g.fill(F); for (const [p, m] of [[N, 1], [Bo, 1.7], [S, 0.8]]) { g.strokeStyle = halo; g.lineWidth = lw * m + 2.4 * dpr; g.stroke(p); g.strokeStyle = core; g.lineWidth = lw * m; g.stroke(p); }
    g.beginPath(); for (const [i, [a, b]] of [[-inner, yh - 0.75], [inner, yh - 0.75], [inner, bot], [-inner, bot]].entries()) { if (!this._at(B, a, b)) break; i ? g.lineTo(this.X, this.Y) : g.moveTo(this.X, this.Y); } g.closePath(); g.clip(); // the ladder stays between the dials
    g.strokeStyle = halo; g.lineWidth = lw * 0.9 + 2.2 * dpr; g.stroke(D); g.strokeStyle = core; g.lineWidth = lw * 0.9; g.stroke(D);
    g.restore();
  }
}
