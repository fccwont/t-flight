// Displays of the fighter cockpits that several jets share: small drawing helpers, radar B-scope, threat scope, stores page, map.
// x = 2d context in design pixels, c = state of fgstate.js (c.d.f22 = tactical data of main.js f22Data())
export const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), pad = (n, k) => String(Math.round(n)).padStart(k, '0');
export const font = (x, px, w = 500, f = '"Consolas","DejaVu Sans Mono",monospace') => { x.font = `${w} ${px}px ${f}`; };
export const text = (x, s, a, b, al = 'left', base = 'middle') => { x.textAlign = al; x.textBaseline = base; x.fillText(s, a, b); };
export const line = (x, ...p) => { x.beginPath(); for (let i = 0; i < p.length; i += 4) { x.moveTo(p[i], p[i + 1]); x.lineTo(p[i + 2], p[i + 3]); } x.stroke(); };
export const ring = (x, a, b, r, fill = false) => { x.beginPath(); x.arc(a, b, r, 0, Math.PI * 2); fill ? x.fill() : x.stroke(); };
// phosphor: a broad dim stroke under a thin bright one
export const glow = (x, col, lw, fn) => { x.strokeStyle = col; x.globalAlpha = 0.22; x.lineWidth = lw * 3.2; fn(); x.globalAlpha = 1; x.lineWidth = lw; fn(); };

const rel = (a) => ((a + 540) % 360) - 180;

// ---- radar, range against azimuth (+-60 deg). o: { col, dim, back, ranges, lang }
export function radar(x, w, h, c, o = {}) {
  const f = c.d?.f22 || {}, col = o.col || '#5dff93', dim = o.dim || '#1f8a45', L = 58, R = w - 54, T = 46, B = h - 62, W = R - L, H = B - T, cx = (L + R) / 2;
  x.fillStyle = o.back || '#04110a'; x.fillRect(0, 0, w, h); const lock = f.lock, far = Math.max(18520, ...(f.bandits || []).filter((b) => Math.abs(b.off) < 60).map((b) => b.dist)), km = o.metric, U = km ? 1000 : 1852, S = (o.ranges || [10, 20, 40, 80, 160]).find((s) => s * U >= (lock ? lock.dist : far) * 1.05) || (o.ranges || [160]).at(-1), px = (off) => cx + (clamp(off, -60, 60) / 60) * (W / 2), py = (d) => B - clamp(d / (S * U), 0, 1) * H;
  // grid and scales
  x.strokeStyle = dim; x.lineWidth = 1.3; line(x, cx, T, cx, B); for (const k of [-30, 30]) { x.setLineDash([3, 7]); line(x, px(k), T, px(k), B); } x.setLineDash([]); for (let i = 1; i < 4; i++) line(x, L, B - (H * i) / 4, L + 12, B - (H * i) / 4, R - 12, B - (H * i) / 4, R, B - (H * i) / 4); for (const k of [-60, -30, 0, 30, 60]) line(x, px(k), B, px(k), B - 9);
  x.fillStyle = col; font(x, 25, 600); text(x, S, R + 8, T + 6); const az = lock ? lock.off : 60 * Math.sin(c.t * 1.25), el = lock ? lock.el : 0; x.beginPath(); const ax = px(az); x.moveTo(ax - 7, B + 16); x.lineTo(ax, B + 5); x.lineTo(ax + 7, B + 16); x.closePath(); x.fill(); const ey = (T + B) / 2 - clamp(el / 30, -1, 1) * H * 0.4; x.strokeStyle = dim; for (let k = -2; k <= 2; k++) line(x, L - 22, (T + B) / 2 - k * H * 0.2, L - 14, (T + B) / 2 - k * H * 0.2); x.beginPath(); x.moveTo(L - 12, ey); x.lineTo(L - 2, ey - 6); x.lineTo(L - 2, ey + 6); x.closePath(); x.fill();
  if (!lock) { x.globalAlpha = 0.16; x.fillStyle = col; x.fillRect(ax - 1.5, T, 3, H); x.globalAlpha = 1; }
  // own attitude
  glow(x, col, 1.6, () => { x.save(); x.beginPath(); x.rect(L, T, W, H); x.clip(); x.translate(cx, (T + B) / 2); x.rotate(-c.roll * DEG); x.translate(0, clamp(c.pitch, -30, 30) * 4.2); x.beginPath(); x.moveTo(-W * 0.42, 0); x.lineTo(-46, 0); x.lineTo(-46, 12); x.moveTo(W * 0.42, 0); x.lineTo(46, 0); x.lineTo(46, 12); x.stroke(); x.restore(); });
  // targets
  for (const b of f.bandits || []) { if (Math.abs(b.off) > 60 || b.dist > S * U || Math.abs(b.el) > 32) continue; const X = px(b.off), Y = py(b.dist); if (b.lock) continue; x.fillStyle = col; x.fillRect(X - 8, Y - 3, 16, 6); }
  if (lock) {
    const X = px(lock.off), Y = py(lock.dist), vx = Math.sin((lock.hdg - c.hdg) * DEG), vy = -Math.cos((lock.hdg - c.hdg) * DEG); glow(x, col, 2, () => { x.strokeRect(X - 9, Y - 9, 18, 18); line(x, X + vx * 10, Y + vy * 10, X + vx * 30, Y + vy * 30); });
    font(x, 23, 600); x.fillStyle = col; text(x, (lock.alt / 1000).toFixed(1).replace('.', '-'), R + 4, clamp(py(lock.dist), T + 34, B - 40)); text(x, `${Math.round(Math.abs(lock.vc))}${lock.vc >= 0 ? '' : ' –'}`, R, T - 20, 'right'); text(x, `${(lock.dist / U).toFixed(1)}`, cx + 40, B + 22); text(x, `${pad(((lock.hdg % 360) + 360) % 360, 3)}°`, L, T - 20);
    const rm = { ir: [600, 9000], rdr: [2200, 34000] }[f.sel]; if (rm) { const a = py(rm[0]), b = py(rm[1]); x.strokeStyle = col; x.lineWidth = 2; line(x, R - 16, a, R - 4, a, R - 16, b, R - 4, b, R - 10, a, R - 10, b); if (lock.dist > rm[0] && lock.dist < rm[1] && Math.floor(c.t * 4) % 2) { font(x, 26, 700); text(x, o.shoot || 'SHOOT', cx, T + 30, 'center'); } const as = clamp(Math.abs(lock.off) / 45, 0, 1); ring(x, cx, (T + B) / 2, 78 - 34 * as); ring(x, cx + clamp(lock.off, -40, 40) * 2.2, (T + B) / 2 - clamp(lock.el, -30, 30) * 2.2, 4, true); }
  } else { const n = (f.bandits || []).filter((b) => Math.abs(b.off) < 60).sort((a, b) => a.dist - b.dist)[0]; if (n) { const X = px(n.off), Y = py(n.dist); x.strokeStyle = col; x.lineWidth = 2; line(x, X - 13, Y - 10, X - 13, Y + 10, X + 13, Y - 10, X + 13, Y + 10); } }
  x.fillStyle = col; font(x, 23, 600); text(x, `G ${Math.round(c.d?.r?.gs || 0)}`, L - 40, h - 20); text(x, `T ${Math.round(c.tas)}`, L + 70, h - 20); text(x, lock ? o.stt || 'STT' : o.rws || 'RWS', cx + 26, h - 20); text(x, { ir: 'SRM', rdr: 'MRM', gun: 'GUN' }[f.sel] || '', R, h - 20, 'right'); if (!f.active) { x.globalAlpha = 0.7; text(x, o.off || 'TRNG', L, T + 14); x.globalAlpha = 1; }
}

// ---- threat scope (round). Bearings relative to the nose; missiles in the air blink
export function threats(x, w, h, c, o = {}) {
  const f = c.d?.f22 || {}, col = o.col || '#66ff9c', dim = o.dim || '#23904c', X = w / 2, Y = h / 2, R = Math.min(w, h) * 0.46; x.fillStyle = o.back || '#03100a'; x.fillRect(0, 0, w, h); x.strokeStyle = dim; x.lineWidth = 2; for (let a = 0; a < 360; a += 30) { const s = Math.sin(a * DEG), k = -Math.cos(a * DEG), i = a % 90 ? 0.94 : 0.88; line(x, X + s * R * i, Y + k * R * i, X + s * R, Y + k * R); }
  x.setLineDash([4, 8]); ring(x, X, Y, R * 0.55); x.setLineDash([]); x.strokeStyle = col; line(x, X - 9, Y, X + 9, Y, X, Y - 9, X, Y + 9); font(x, 27, 700);
  for (const b of f.bandits || []) { if (b.dist > 75000) continue; const r = R * clamp(0.22 + b.dist / 60000, 0.22, 0.82), a = b.off * DEG, u = X + Math.sin(a) * r, v = Y - Math.cos(a) * r; x.fillStyle = col; x.strokeStyle = col; text(x, o.sym?.(b) || '29', u, v, 'center'); x.lineWidth = 2; line(x, u - 14, v - 15, u, v - 24, u, v - 24, u + 14, v - 15); if (Math.abs(rel(b.hdg + 180 - b.brg)) < 12 && b.dist < 25000) x.strokeRect(u - 19, v - 16, 38, 32); }
  for (const m of f.msl || []) if (m.in) { const a = rel(Math.atan2(m.x - (c.d.own?.x || 0), -(m.z - (c.d.own?.z || 0))) / DEG - c.hdg) * DEG, r = R * clamp(m.dist / 12000, 0.2, 0.8), u = X + Math.sin(a) * r, v = Y - Math.cos(a) * r; if (Math.floor(c.t * 6) % 2) { x.strokeStyle = col; x.lineWidth = 3; x.beginPath(); x.moveTo(u, v - 17); x.lineTo(u + 17, v); x.lineTo(u, v + 17); x.lineTo(u - 17, v); x.closePath(); x.stroke(); x.fillStyle = col; text(x, 'M', u, v + 1, 'center'); } }
  if (o.cm !== false) { x.fillStyle = dim; font(x, 20, 600); text(x, `CM ${f.cm ?? c.d?.flares ?? 0}`, X, Y + R * 0.72, 'center'); }
}

// ---- moving map, heading up: airfields, ship, targets, compass rose
export function mapPage(x, X, Y, R, c, o = {}) {
  const f = c.d?.f22 || {}, T = f.tac || {}, own = c.d?.own || { x: 0, z: 0, heading: 0 }, nm = o.range || 40, k = R / (nm * 1852), h = c.hdg * DEG, C = Math.cos(h), S = Math.sin(h), at = (p) => { const dx = p.x - own.x, dz = p.z - own.z; return [X + (dx * C + dz * S) * k, Y + (-dx * S + dz * C) * k]; }, col = o.col || '#7dffb0', a2 = o.col2 || '#69c8ff';
  x.strokeStyle = o.dim || '#3a6b52'; x.lineWidth = 1.5; ring(x, X, Y, R); ring(x, X, Y, R / 2); x.fillStyle = col; font(x, o.size || 20, 600); for (let a = 0; a < 360; a += 10) { const g = (a - c.hdg) * DEG, s = Math.sin(g), q = -Math.cos(g), l = a % 30 ? 7 : 13; line(x, X + s * R, Y + q * R, X + s * (R - l), Y + q * (R - l)); if (a % 30 === 0) text(x, a % 90 ? String(a / 10) : 'NESW'[a / 90], X + s * (R + 15), Y + q * (R + 15), 'center'); }
  const clip = (p) => Math.hypot(p[0] - X, p[1] - Y) < R - 6; x.strokeStyle = a2; x.fillStyle = a2; for (const a of T.airports || c.d?.airports || []) { const p = at(a); if (!clip(p)) continue; ring(x, p[0], p[1], 6); line(x, p[0], p[1] - 10, p[0], p[1] + 10); text(x, a.id || '', p[0] + 11, p[1] - 9); }
  const wp = c.wp; if (wp?.on) { const g = (wp.brg - c.hdg) * DEG, r = Math.min(R, wp.dist * 1852 * k), u = X + Math.sin(g) * r, v = Y - Math.cos(g) * r; x.strokeStyle = '#ffd34a'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(u, v - 9); x.lineTo(u + 9, v); x.lineTo(u, v + 9); x.lineTo(u - 9, v); x.closePath(); x.stroke(); x.setLineDash([5, 5]); line(x, X, Y, u, v); x.setLineDash([]); }
  for (const b of f.bandits || []) { const p = at(b); if (!clip(p)) continue; x.fillStyle = x.strokeStyle = b.lock ? '#ff5a4a' : '#ff9a6a'; x.save(); x.translate(...p); x.rotate((b.hdg - c.hdg) * DEG); x.beginPath(); x.moveTo(0, -9); x.lineTo(7, 7); x.lineTo(-7, 7); x.closePath(); b.lock ? x.fill() : x.stroke(); x.restore(); }
  x.strokeStyle = col; x.lineWidth = 2.5; line(x, X, Y - 13, X, Y + 12, X - 12, Y - 1, X + 12, Y - 1, X - 6, Y + 10, X + 6, Y + 10);
}
