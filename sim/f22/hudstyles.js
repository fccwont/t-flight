// Other looks of the head-up display (hud.js calls them; the F-22 look with round dials is drawn there):
//   'us'    F-15C: moving scales with a window for airspeed (left) and altitude (right), gun cross
//   'navy'  F-14B with the digital display: windows only, vertical speed above the altitude, bank scale
//   'viper' F-16C: a low, narrow glass: scales below the line of sight, load factor in the upper corner, heading along the lower edge
//   'ru'    MiG-29, Su-35: the aircraft symbol banks on a fixed scale, pitch scale beside it, km/h and metres
// H = JetHud (poly, arc, dot, text), K = { s, B, N, Bo, F, t, lh, dy, top, bot, yh, half(b), P } from hud.js; everything in degrees on
// the glass, a right, b up.
import { textW } from './vfont.js';

const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), pad = (n, k) => String(n).padStart(k, '0'), m2 = (v) => (v < 1 ? v.toFixed(2) : v.toFixed(2));

// places: line of the left and the right scale, free width between them, half height of the scales
export function places(style, half, t, dy) {
  if (style === 'ru') { const w = Math.min(half(2.5), half(-2.5), half(0)) - 0.35; return { w, L: -w, R: w, inner: w, hT: 2.7 }; }
  const low = style === 'viper', hT = low ? 2.7 : 3.1, w = low ? Math.min(half(dy + hT), half(dy - hT)) - 0.75 : Math.min(half(hT), half(-hT), half(0)) - 0.3, a = textW('000', t) + 0.78, b = textW('00', t) + textW('000', t * 0.8) + t * 0.2 + 0.78;
  return { w, L: a - w, R: w - b, inner: Math.max(1.6, Math.min(w - a, w - b) - 0.3), hT };
}

export function american(H, K, navy) {
  const { s, B, N, Bo, t, lh, half, P } = K, cas = Math.max(0, Math.round(s.cas)), alt = Math.max(0, Math.round(s.alt / 10) * 10), th = Math.floor(alt / 1000), hu = pad(alt % 1000, 3), dy = navy ? 1.1 : K.dy, h = t * 0.5 + 0.24, hT = navy ? h : P.hT, viper = s.style === 'viper';
  const win = (x, m, w) => { const e = x + m * (w + 0.72); navy ? H.poly(N, B, x + m * 0.3, dy + h, e, dy + h, e, dy - h, x + m * 0.3, dy - h, x + m * 0.3, dy + h) : H.poly(N, B, x + m * 0.08, dy, x + m * 0.42, dy + h, e, dy + h, e, dy - h, x + m * 0.42, dy - h, x + m * 0.08, dy); };
  const scale = (x, m, v0, per, minor, major, lab) => { for (let v = Math.ceil((v0 - hT * per) / minor) * minor; v <= v0 + hT * per; v += minor) { const y = dy + (v - v0) / per; if (v < 0 || Math.abs(y - dy) < h + 0.08) continue; const big = Math.abs(v / major - Math.round(v / major)) < 1e-6; H.poly(N, B, x, y, x + m * (big ? 0.6 : 0.32), y); if (big && Math.abs(y - dy) > h + t * 0.45) H.text(N, B, lab(v), x + m * 0.82, y, t * 0.78, m < 0 ? 'right' : 'left'); } };
  const w1 = textW('000', t), w2 = textW('00', t) + textW('000', t * 0.8) + t * 0.2;
  if (!navy) { scale(P.L, -1, Math.max(0, s.cas), 25, 10, 50, (v) => v); scale(P.R, 1, Math.max(0, s.alt), 250, 100, 500, (v) => (v / 1000).toFixed(1)); }
  win(P.L, -1, w1); H.text(N, B, cas, P.L - 0.57, dy, t, 'right'); win(P.R, 1, w2);
  if (th) { const e = P.R + 0.57 + w2, a = textW(hu, t * 0.8); H.text(N, B, hu, e, dy - t * 0.12, t * 0.8, 'right'); H.text(N, B, th, e - a - t * 0.2, dy, t * 1.02, 'right'); } else H.text(N, B, alt, P.R + 0.57 + w2, dy, t, 'right');
  if (s.ap?.on || s.ap?.at) { const y = dy + hT + 0.2 + t * 0.6; if (s.ap.at) H.text(N, B, Math.round(s.ap.spd), P.L - 0.3, y, t * 0.82, 'right'); if (s.ap.on) H.text(N, B, Math.round(s.ap.alt), P.R + 0.3, y, t * 0.82); }
  if (navy) H.text(N, B, Math.round(s.vs / 10) * 10, P.R + 0.57 + w2, dy + h + (s.ap?.on ? t * 1.3 : 0) + 0.25 + t * 0.45, t * 0.8, 'right');
  if (viper) return under(H, K);
  // ---- lines under the scales
  let y = dy - hT - 0.35 - t * 0.6; const row = (a, b) => { const e = Math.min(P.w, Math.min(half(y + t / 2), half(y - t / 2)) - 0.35); if (a) H.text(N, B, a, -e, y, t * 0.9); if (b) H.text(N, B, b, e, y, t * 0.9, 'right'); y -= lh; }, C = s.carrier, app = s.gearDown && !s.onGround, st = [];
  if (s.gearTransit) st.push('GEAR'); if (s.hook) st.push('HOOK'); if (s.speedbrake > 0.05) st.push('SB'); if (s.parking) st.push('BRK'); if (C?.bar) st.push('BAR');
  const dist = C?.dist != null ? `${navy ? '' : 'N '}${C.dist < 100 ? C.dist.toFixed(1) : Math.round(C.dist)}` : null, name = C?.dist != null ? String(C.label || 'CVN').slice(0, 5) : null, ra = s.ralt != null && s.ralt < 5000 ? `R ${Math.round(s.ralt / 10) * 10}` : null, g = `${navy ? 'G ' : ''}${s.g.toFixed(1)}${navy ? '' : ` ${Math.max(s.maxG || 1, 1).toFixed(1)}`}`, w = s.wpn && !(C?.ball != null && app) ? `${s.wpn.name} ${s.wpn.n}` : null;
  if (navy) { row(`α ${s.alpha.toFixed(1)}`, ra || dist); row(`M ${m2(s.mach)}`, ra ? dist : name); row(g, ra ? name : st.shift()); row(s.maxG > 2 ? `  ${s.maxG.toFixed(1)}` : null, st.shift()); }
  else { row(m2(s.mach), ra || dist); row(g, ra ? dist : name); row(app ? `α ${s.alpha.toFixed(1)}` : null, app ? `VV ${Math.round(s.vs / 10) * 10}` : st.shift()); if (st.length) row(null, st.shift()); }
  y = Math.max(K.bot + 0.75 + t * 0.5, -11); const f = `F ${(s.fuel / 1000).toFixed(1)}`; row(navy ? f : w, navy ? w : s.ab > 0.01 ? `AB${Math.max(1, Math.ceil(s.ab * 5))}` : `${Math.round(s.n2)}%`);
}

// F-16: load factor in the upper corner, lines under the scales, heading and bank along the lower edge; with the gear down the heading goes up,
// and both make room when the flight path marker comes down to them
function under(H, K) {
  const { s, B, N, Bo, t, lh, half, P, dy, top, bot, fb } = K, C = s.carrier, app = s.gearDown && !s.onGround, up = app && top < 6, yb = up ? top - 0.7 : bot + 0.95 + t * 1.5, wide = (y) => Math.min(P.w, half(y + t / 2) - 0.7, half(y - t / 2) - 0.7), l = [], r = [];
  H.text(N, B, s.g.toFixed(1), -P.w, Math.min(top - 0.45 - t / 2, dy + P.hT + 0.55 + t * 0.6 + lh), t * 0.9);
  l.push(s.wpn && !app ? `${s.wpn.name} ${s.wpn.n}` : app && C?.icls ? 'ILS' : 'NAV', m2(s.mach), Math.max(s.maxG || 1, 1).toFixed(1), app ? `α ${s.alpha.toFixed(1)}` : s.ab > 0.01 ? `AB${Math.max(1, Math.ceil(s.ab * 5))}` : `${Math.round(s.n2)}%`);
  if (s.ralt != null && s.ralt < 5000) r.push(`R ${Math.round(s.ralt / 10) * 10}`); if (C?.dist != null) r.push(`${C.dist < 100 ? C.dist.toFixed(1) : Math.round(C.dist)}>${String(C.label || 'APT').slice(0, 4)}`);
  if (app) r.push(`VV ${Math.round(s.vs / 10) * 10}`); if (s.gearTransit) r.push('GEAR'); if (s.speedbrake > 0.05) r.push('SB'); if (s.parking) r.push('BRK');
  for (let i = 0, y = dy - P.hT - 0.35 - t * 0.6, e = wide(y - lh * 3) - 0.2; i < 4; i++, y -= lh) { if (l[i]) H.text(N, B, l[i], -e, y, t * 0.9); if (r[i]) H.text(N, B, r[i], e, y, t * 0.9, 'right'); }
  // heading: marks over the numbers, the value in a box
  const low = (key, at) => (H[key] = !app && fb < at + (H[key] ? 0.6 : 0)); // (a little play, else they flicker)
  if (low('deep', yb + 1.9)) return;
  const kh = 0.27, half2 = Math.min(wide(yb) * 0.66, 4.8), hb = yb - 0.3 - t * 0.55, bw = textW('000', t) / 2 + 0.26, bh = t * 0.5 + 0.2;
  for (let d = Math.ceil((s.heading - half2 / kh) / 5) * 5; d <= s.heading + half2 / kh; d += 5) { const x = (d - s.heading) * kh, ten = d % 10 === 0; H.poly(N, B, x, yb, x, yb + (ten ? 0.5 : 0.28)); if (ten && Math.abs(x) > bw + t * 0.72) H.text(N, B, pad((((d / 10) % 36) + 36) % 36, 2), x, hb, t * 0.78, 'center'); }
  H.poly(N, B, -bw, hb - bh, bw, hb - bh, bw, hb + bh, -bw, hb + bh, -bw, hb - bh); H.text(N, B, pad(Math.round(((s.heading % 360) + 360) % 360) % 360, 3), 0, hb, t, 'center'); H.poly(N, B, 0, yb + 0.62, 0, yb + 1.05);
  if (C?.brg != null) { const d = (((C.brg - s.heading) % 360) + 540) % 360 - 180, x = clamp(d * kh, -half2, half2); H.poly(Bo, B, x - 0.24, yb + 1.0, x, yb + 0.6, x + 0.24, yb + 1.0); }
  // bank: marks under the ladder
  if (up || low('mid', yb + 5.2)) return;
  const R = Math.min(5.6, dy + 1.2 - (yb + 1.6)), cy = yb + 1.6 + R; if (R < 2.5) return; for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) { const c = (180 - a) * DEG, q = a % 30 ? 0.3 : 0.5; H.poly(N, B, Math.sin(c) * R, cy + Math.cos(c) * R, Math.sin(c) * (R + q), cy + Math.cos(c) * (R + q)); }
  const c = (180 + clamp(s.bank, -50, 50)) * DEG, e = 3.2 * DEG, i = R - 0.62, o = R - 0.08; H.poly(N, B, Math.sin(c) * o, cy + Math.cos(c) * o, Math.sin(c + e) * i, cy + Math.cos(c + e) * i, Math.sin(c - e) * i, cy + Math.cos(c - e) * i, Math.sin(c) * o, cy + Math.cos(c) * o);
}

export function russian(H, K) {
  const { s, B, N, Bo, F, t, half, P, yh, dy } = K, C = s.carrier, app = s.gearDown && !s.onGround, hd = ((s.heading % 360) + 360) % 360;
  // ---- heading scale: tens of degrees, fixed index
  const kh = 0.3, hw = Math.min(P.w * 0.72, 4.4), e0 = Math.min(P.w, half(yh - 1.5) - 0.35); H.poly(N, B, -hw, yh, hw, yh); H.poly(N, B, -0.28, yh - 0.55, 0, yh - 0.08, 0.28, yh - 0.55);
  for (let d = Math.ceil((hd - hw / kh) / 5) * 5; d <= hd + hw / kh; d += 5) { const x = (d - hd) * kh, ten = d % 10 === 0; H.poly(N, B, x, yh, x, yh + (ten ? 0.46 : 0.26)); if (ten && Math.abs(x) < hw - 0.35) H.text(N, B, pad((((d / 10) % 36) + 36) % 36, 2), x, yh + 0.6 + t * 0.55, t * 0.8, 'center'); }
  if (C?.brg != null) { const d = (((C.brg - hd) % 360) + 540) % 360 - 180, x = clamp(d * kh, -hw, hw); H.poly(Bo, B, x, yh, x, yh - 0.7); }
  // ---- speed (km/h) and altitude (m): big digits left and right under the scale
  const ys = yh - 0.55 - t * 0.7, m = s.alt * 0.3048, ra = s.ralt != null ? s.ralt * 0.3048 : null, S = (v, d) => String(Math.round(v / d) * d);
  H.text(N, B, S(Math.max(0, s.cas) * 1.852, 5), -e0, ys, t * 1.12); H.text(N, B, S(Math.max(0, m), m < 1000 ? 5 : 10), e0, ys, t * 1.12, 'right'); if (ra != null && ra < 1500) H.text(N, B, `Р ${S(ra, ra < 100 ? 1 : 5)}`, e0, ys - t * 1.45, t * 0.82, 'right');
  if (s.ap?.at) H.text(N, B, S(s.ap.spd * 1.852, 5), -e0, ys - t * 1.45, t * 0.82);
  // ---- aircraft symbol, banking against fixed marks
  const b = s.bank * DEG, c = Math.cos(b), n = Math.sin(b), r = (x, y) => [x * c + y * n, dy - x * n + y * c], L = (p, ...a) => { const o = []; for (let i = 0; i < a.length; i += 2) o.push(...r(a[i], a[i + 1])); H.poly(p, B, ...o); };
  const R = Math.min(2.5, P.w * 0.38); L(Bo, -R, 0, -0.6, 0); L(Bo, 0.6, 0, R, 0); L(Bo, 0, 0.3, 0, 1.15); H.arc(Bo, B, 0, dy, 0.3, 0, 360, 16); for (const a of [0, 15, 30, 45, 60]) for (const q of [-1, 1]) { const x = Math.cos(a * DEG) * q, y = -Math.sin(a * DEG), i = R + 0.18, o = i + (a % 30 ? 0.26 : 0.46); H.poly(N, B, x * i, dy + y * i, x * o, dy + y * o); }
  // ---- pitch scale on the right: numbers move past a fixed mark
  const x = Math.min(P.w - textW('-10', t * 0.78) - 0.4, R + 1.5), kp = 0.17; H.poly(N, B, x - 0.75, dy, x - 0.15, dy); for (let p = Math.ceil((s.pitch - P.hT / kp) / 5) * 5; p <= s.pitch + P.hT / kp; p += 5) { if (Math.abs(p) > 90) continue; const y = dy + (p - s.pitch) * kp; H.poly(N, B, x, y, x + (p % 10 ? 0.22 : 0.42), y); if (p % 10 === 0) H.text(N, B, p, x + 0.62, y, t * 0.72); }
  // ---- lines below: mode, load factor, angle of attack | weapon, distance (km)
  let y = Math.max(K.bot + 0.8 + t * 0.5, -10.5); const row = (a, q) => { const e = Math.min(P.w, half(y) - 0.4); if (a) H.text(N, B, a, -e, y, t * 0.9); if (q) H.text(N, B, q, e, y, t * 0.9, 'right'); y += K.lh; }, W = s.wpn ? { SRM: 'ИК', MRM: 'РЛ', GUN: 'ВПУ' }[s.wpn.name] || s.wpn.name : null, st = s.gearTransit ? 'ШАССИ' : s.speedbrake > 0.05 ? 'ТОРМОЗ' : s.parking ? 'СТОЯН' : null;
  row(app ? 'ПОС' : W && s.wpn.n > 0 && s.armed ? 'ОПТ' : 'МРШ', C?.dist != null ? (C.dist * 1.852).toFixed(1) : null); row(`α ${s.alpha.toFixed(0)}`, W ? `${W} ${s.wpn.n}` : null); row(`n ${s.g.toFixed(1)}`, st); if (app) row(null, `${(s.vs * 0.00508).toFixed(1)}`);
  void F;
}
