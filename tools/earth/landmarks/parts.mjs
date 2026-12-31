// Shared building parts for the landmark models: walls with real window openings, lead domes on drums, minarets, flags.
import { Mesh, M, THREE, lerp, clamp, smooth, ccw } from './kit.mjs';
const PI = Math.PI;
export const LEADC = 0x9aa0a4, GOLD = [0.75, 0.48, 0.12], GLASS = 0x20262a;
// world offset [east, north] metres -> local for a heading (deg)
export const toLocal = (hd) => { const a = hd * PI / 180; return ([e, n]) => [e * Math.cos(a) - n * Math.sin(a), -e * Math.sin(a) - n * Math.cos(a)]; };
// outline of a window: rectangle or arch
function outline(w) { const hw = w.w / 2, u = w.u; if (!w.arch) return [[u + hw, w.y], [u + hw, w.y + w.h], [u - hw, w.y + w.h], [u - hw, w.y]]; const rise = hw * (w.arch === true ? 1 : w.arch), ys = w.y + w.h - rise, p = [[u + hw, w.y], [u + hw, ys]], n = w.seg || (w.w > 5 ? 20 : 8); for (let i = 1; i < n; i++) { const a = i / n * PI, c = Math.cos(a); p.push([u + hw * c, ys + rise * (rise > hw * 1.02 ? 1 - Math.pow(Math.abs(c), 1.45) : Math.sin(a))]); } p.push([u - hw, ys], [u - hw, w.y]); return p; }
/** Planar wall from a to b ([x,z], counter-clockwise from above = outside on the right hand), y0..y1, with openings.
 *  wins: { u (from a), y, w, h, arch, d (reveal depth), pane: [mat, col, flood, aux], frame: [mat, col], fw } ; top(u): optional raised outline points [[u, y]…] */
export function wall(m, a, b, y0, y1, wins = [], { hi = true, top = null } = {}) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), r = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-r[1], r[0]], keep = [m.mat, m.col, m.flood, m.aux];
  const W = (u, y, d = 0) => [a[0] + r[0] * u - n[0] * d, y, a[1] + r[1] * u - n[1] * d], N = [n[0], 0, n[1]];
  const sheet = (ring, holes, d) => { const V = (p) => new THREE.Vector2(p[0], p[1]), all = [...ring, ...holes.flat()], tr = THREE.ShapeUtils.triangulateShape(ring.map(V), holes.map((h) => h.map(V))); const base = all.map((p) => m.v(W(p[0], p[1], d), N, p[0], p[1])); for (const t of tr) { const [p, q, s] = t.map((i) => all[i]); const ar = (q[0] - p[0]) * (s[1] - p[1]) - (s[0] - p[0]) * (q[1] - p[1]); m.I.push(base[t[0]], base[ar > 0 ? t[1] : t[2]], base[ar > 0 ? t[2] : t[1]]); } };
  const ring = [[0, y0], [L, y0], ...(top ? top(L) : [[L, y1], [0, y1]])];
  const O = wins.map((w) => ({ w, p: outline(w) }));
  if (hi) sheet(ring, O.map((o) => o.p), 0); else sheet(ring, [], 0);
  for (const { w, p } of O) {
    const d = hi ? w.d ?? 0.35 : -0.06;
    if (hi) { if (w.reveal) m.set(...w.reveal); for (let i = 0; i < p.length; i++) { const s = p[i], t = p[(i + 1) % p.length]; m.quad(W(s[0], s[1], 0), W(t[0], t[1], 0), W(t[0], t[1], d), W(s[0], s[1], d)); } }
    if (w.pane !== null) { m.set(...(w.pane || [M.WIN, GLASS, 0.8])); sheet(p, w.paneHoles || [], d); }
    if (hi && w.grid) { m.set(M.PLASTER, w.gridCol || 0xb9b5aa, 0.5); const gh = w.grid, hw = w.w / 2, rise = w.arch ? hw * (w.arch === true ? 1 : w.arch) : 0; for (let x = w.u - hw + gh; x < w.u + hw - gh * 0.3; x += gh) { const k = Math.abs(x - w.u) / hw, yt = w.y + w.h - rise + rise * Math.sqrt(Math.max(0, 1 - k * k)); m.quad(W(x - 0.05, w.y, d - 0.06), W(x + 0.05, w.y, d - 0.06), W(x + 0.05, yt, d - 0.06), W(x - 0.05, yt, d - 0.06)); } for (let y = w.y + gh; y < w.y + w.h - gh * 0.3; y += gh) { const over = y - (w.y + w.h - rise), k = over > 0 && rise ? Math.sqrt(Math.max(0, 1 - (over / rise) ** 2)) : 1; m.quad(W(w.u - hw * k, y - 0.05, d - 0.06), W(w.u + hw * k, y - 0.05, d - 0.06), W(w.u + hw * k, y + 0.05, d - 0.06), W(w.u - hw * k, y + 0.05, d - 0.06)); } }
    if (hi && w.frame) { m.set(...w.frame); const k = w.fw || 0.25, e = -0.08; for (let i = 0; i < p.length - (w.arch ? 1 : 0); i++) { const s = p[i], t = p[(i + 1) % p.length], cy = w.arch ? w.y + w.h - (w.w / 2) : w.y + w.h / 2, q = (z) => { if (!w.arch) return [z[0] + Math.sign(z[0] - w.u) * k, z[1] + Math.sign(z[1] - cy) * k]; const dx = z[0] - w.u, dy = Math.max(0, z[1] - cy), l = Math.hypot(dx, dy) || 1; return [z[0] + dx / l * k, z[1] + dy / l * k]; }, S = q(s), T = q(t); m.quad(W(...s, e), W(...S, e), W(...T, e), W(...t, e)); m.quad(W(...S, e), W(...S, 0), W(...T, 0), W(...T, e)); m.quad(W(...t, e), W(...t, 0), W(...s, 0), W(...s, e)); } }
    m.set(...keep);
  }
  return { L, W };
}
// even row of identical windows over a wall of length L
export const row = (L, n, y, w, h, o = {}) => Array.from({ length: n }, (_, i) => ({ u: (o.m0 || 0) + (L - (o.m0 || 0) - (o.m1 || o.m0 || 0)) * (i + 0.5) / n, y, w, h, ...o }));
// box of walls: rect [x0, z0, x1, z1]; wins = { s, e, n, w } functions (L) -> windows  (s = +z side, e = +x, n = -z, w = -x)
export function block(m, [x0, z0, x1, z1], y0, y1, wins = {}, o = {}) {
  const C = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];
  ['s', 'e', 'n', 'w'].forEach((k, i) => { if (o.skip && o.skip.includes(k)) return; const a = C[i], b = C[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]); wall(m, a, b, y0, y1, wins[k] ? wins[k](L) : [], o); });
}
export const flatRoof = (m, r, y, over = 0.3, th = 0.25, set = [M.LEAD, LEADC, 0.1]) => { m.set(...set); m.box(r[0] - over, y, r[1] - over, r[2] + over, y + th, r[3] + over, { bottom: true }); };
// finial (alem): gilt spheres on a rod
export function finial(m, x, y, z, h, seg = 8) { m.set(M.METAL, GOLD, 0.8); const P = [[h * 0.16, 0], [h * 0.19, h * 0.07], [h * 0.05, h * 0.2], [h * 0.09, h * 0.29], [h * 0.03, h * 0.38], [h * 0.065, h * 0.47], [h * 0.02, h * 0.56], [h * 0.045, h * 0.64], [h * 0.015, h * 0.72], [h * 0.01, h]]; m.lathe(P.map(([r, q]) => [r, y + q]), seg, { cx: x, cz: z }); }
/** Dome with a windowed drum: r radius at the springing, y springing height, h rise, drum {y0, r, n windows, w, h, fins} */
export function dome(m, x, y, z, r, h, { hi = true, seg = 48, drum = null, a0 = 0, a1 = 2 * PI, fin = 0, stone = [M.STONE, 0xb3aa98, 0.6], lead = [M.LEAD, LEADC, 0.45], eave = 0.35 } = {}) {
  const full = Math.abs(a1 - a0 - 2 * PI) < 1e-6; if (!hi) seg = Math.max(8, Math.round(seg / 3));
  if (drum) {
    const n = drum.n, R = drum.r || r + 0.2, q = (a, d = 0) => [x + Math.sin(a) * (R + d), z + Math.cos(a) * (R + d)];
    const N = hi ? n : Math.max(8, Math.round(n / 2));
    for (let i = 0; i < N; i++) { const A = a0 + (a1 - a0) * i / N, B = a0 + (a1 - a0) * (i + 1) / N, a = q(A), b = q(B), L = Math.hypot(b[0] - a[0], b[1] - a[1]); m.set(...stone); wall(m, a, b, drum.y0, y, [{ u: L / 2, y: drum.y0 + drum.sill, w: Math.min(drum.w, L * 0.7), h: drum.h, arch: true, seg: 6, d: 0.45, pane: [M.WIN, GLASS, 0.9], grid: hi && drum.w > 1 ? 0.42 : 0, ...(drum.win || {}) }], { hi });
      if (hi && drum.fin) { const c = [Math.sin(A), Math.cos(A)], t = [c[1], -c[0]], f = drum.fin, P = (d, s, Y) => [x + c[0] * (R + d) + t[0] * s, Y, z + c[1] * (R + d) + t[1] * s], y0 = drum.y0, yt = drum.y0 + f.h; m.set(...(f.set || stone)); m.quad(P(f.d, f.w, y0), P(f.d, -f.w, y0), P(f.d, -f.w, yt), P(f.d, f.w, yt)); m.quad(P(f.d, f.w, y0).slice(), P(f.d, f.w, yt), P(-0.5, f.w, yt + f.s), P(-0.5, f.w, y0)); m.quad(P(f.d, -f.w, yt), P(f.d, -f.w, y0), P(-0.5, -f.w, y0), P(-0.5, -f.w, yt + f.s)); m.set(...lead); m.quad(P(f.d + 0.12, f.w + 0.1, yt), P(f.d + 0.12, -f.w - 0.1, yt), P(-0.5, -f.w - 0.1, yt + f.s), P(-0.5, f.w + 0.1, yt + f.s)); } }
    m.set(...lead); m.lathe([[R + 0.05, y - 0.02], [R + eave, y], [R + eave, y], [R + eave, y + 0.2], [R + eave, y + 0.2], [r, y + 0.35 + (R - r) * 0.3]], seg, { cx: x, cz: z, a0, a1 }); y += 0.3 + (R - r) * 0.3;
  }
  m.set(...lead); m.dome(x, y, z, r, h, seg, hi ? 12 : 4, { a0, a1 });
  if (fin && full) finial(m, x, y + h - 0.1, z, fin, hi ? 8 : 4);
}
// tent-like lead roof on a polygon / small dome (cupola)
export function cupola(m, x, z, r, y0, y1, h, { n = 8, hi = true, stone = [M.STONE, 0xb3aa98, 0.6], fin = 1.2, win = true } = {}) { const q = (i, R = r) => { const a = (i + 0.5) / n * 2 * PI; return [x + Math.sin(a) * R, z + Math.cos(a) * R]; }; m.set(...stone); for (let i = 0; i < n; i++) { const a = q(i), b = q(i + 1), L = Math.hypot(b[0] - a[0], b[1] - a[1]); wall(m, a, b, y0, y1, win && hi && L > 0.9 ? [{ u: L / 2, y: y0 + (y1 - y0) * 0.25, w: L * 0.45, h: (y1 - y0) * 0.55, arch: true, d: 0.2 }] : [], { hi }); } dome(m, x, y1, z, r * 1.03, h, { hi, seg: 20, fin }); }
/** Ottoman minaret: { x, z, r shaft radius, y0, base (height of the base block), rb, H to the cone tip, balconies [y…], cone, sides, brick } */
export function minaret(m, o, hi = true) {
  const { x, z, r, y0 = -3, base, rb = r * 1.75, H, balc, cone, stone = [M.STONE, 0xbdb6a6, 0.75, 0.25], flute = 0.05 } = o, seg = hi ? 24 : 8;
  m.set(...stone);
  if (o.square) { m.box(x - rb, y0, z - rb, x + rb, base * 0.8, z + rb); m.prism([[rb * 1.3, base * 0.8], [r * 1.12, base]], 4, { a0: PI / 4, cx: x, cz: z }); } else m.prism([[rb, y0], [rb, base * 0.78], [r * 1.12, base]], hi ? 12 : 6, { cx: x, cz: z });
  const cy = H - cone; let y = base, R = r * 1.08;
  const shaft = (ya, yb, ra, rb2) => m.lathe([[ra, ya], [rb2, yb]], seg, { cx: x, cz: z, flute: hi ? flute : 0, fluteN: 16 });
  for (const b of balc) {
    const c = r * 1.15; shaft(y, b - c * 1.3, R, R * 0.97); R *= 0.97;
    const bo = r * 1.75; // muqarnas corbel in 4 stepped rings
    if (hi) { const pr = [[R, b - c * 1.3]]; for (let k = 1; k <= 4; k++) { const rr = lerp(R, bo, (k / 4) ** 0.8), yy = b - c * 1.3 + c * 1.3 * k / 4; pr.push([rr, yy - c * 0.12], [rr, yy]); } for (let k = 0; k + 1 < pr.length; k++) m.lathe([pr[k], pr[k + 1]], seg, { cx: x, cz: z, flute: k < 8 ? 0.05 : 0, fluteN: 24 }); } else m.lathe([[R, b - c * 1.3], [bo, b]], seg, { cx: x, cz: z });
    m.lathe([[bo, b], [bo * 1.04, b + 0.05], [bo * 1.04, b + 0.05], [bo * 1.04, b + 1.15], [bo * 1.04, b + 1.15], [bo * 0.92, b + 1.15], [bo * 0.92, b + 1.15], [bo * 0.92, b + 0.12], [bo * 0.92, b + 0.12], [R * 0.9, b + 0.1]], seg, { cx: x, cz: z });
    y = b + 0.1; R *= 0.93;
    if (hi) { const k = [m.mat, m.col, m.flood, m.aux]; m.set(M.PLAIN, 0x171614, 0.1); const a = 2.2; const P = (s, Y) => [x + Math.sin(a + s) * (R + 0.03), Y, z + Math.cos(a + s) * (R + 0.03)]; m.quad(P(-0.35, y), P(0.35, y), P(0.35, y + 1.9), P(-0.35, y + 1.9)); m.set(...k); }
  }
  shaft(y, cy, R, R * 0.96); R *= 0.96;
  m.lathe([[R, cy - 0.3], [R * 1.22, cy], [R * 1.22, cy], [R * 1.22, cy + 0.25]], seg, { cx: x, cz: z });
  m.set(M.LEAD, 0x747b82, 0.5, 0.1); m.lathe([[R * 1.24, cy + 0.25], [R * 0.72, cy + cone * 0.4], [0.06, H]], seg, { cx: x, cz: z });
  finial(m, x, H - 0.3, z, cone * 0.22 + 0.8, hi ? 8 : 4);
  if (o.pole !== false && hi) { /* loudspeakers on the first balcony */ m.set(M.METAL, 0xaaaaaa, 0.3); }
}
// flag on a pole: slightly waving, height w metres (hoist), length 1.5 w
export function flag(m, x, y0, z, H, w, dir = 0, hi = true) {
  m.set(M.METAL, 0xdedede, 0.3); m.lathe([[0.12 + H * 0.004, y0], [0.06, y0 + H]], hi ? 8 : 4, { cx: x, cz: z }); m.set(M.FLAG, 0xffffff, 0.7); const n = hi ? 14 : 2, c = Math.cos(dir), s = Math.sin(dir);
  m.grid((u, v) => { const l = u * w * 1.5, a = Math.sin(u * 7) * 0.10 * w * u; return [x + c * l - s * a, y0 + H - 0.2 - w + v * w - 0.10 * w * u * u, z + s * l + c * a]; }, n, hi ? 4 : 1, { uv: (u, v) => [u * 1.5, v] });
}
// the Greek flag: nine stripes, cross in the canton (the material FLAG draws the Turkish one)
export function flagGR(m, x, y0, z, H, h, dir = 0, hi = true) {
  m.set(M.METAL, 0xe4e4e4, 0.4); m.lathe([[0.07 + H * 0.004, y0], [0.07, y0 + H]], hi ? 8 : 4, { cx: x, cz: z }); const w = h * 1.5, n = hi ? 12 : 3, C = Math.cos(dir), S = Math.sin(dir), P = (u, v) => { const a = Math.sin(u * 7) * 0.11 * h * u, l = u * w + 0.1; return [x + l * C - a * S, y0 + H - 0.2 - h + v * h - 0.12 * h * u * u, z + l * S + a * C]; };
  const blue = [0.004, 0.112, 0.43], white = [0.8, 0.8, 0.8], c = 10 / 27, part = (u0, u1, v0, v1, col) => { m.set(M.PLAIN, col, 0.7); const k = Math.max(1, Math.round((u1 - u0) * n)); for (let i = 0; i < k; i++) { const a = lerp(u0, u1, i / k), b = lerp(u0, u1, (i + 1) / k); m.quad(P(a, v0), P(b, v0), P(b, v1), P(a, v1)); } };
  for (let s = 0; s < 9; s++) part(s < 5 ? c : 0, 1, 1 - (s + 1) / 9, 1 - s / 9, s % 2 ? white : blue);
  for (let i = 0; i < 5; i++) { const v1 = 1 - i / 9, v0 = v1 - 1 / 9; if (i === 2) part(0, c, v0, v1, white); else { part(0, c * 0.4, v0, v1, blue); part(c * 0.4, c * 0.6, v0, v1, white); part(c * 0.6, c, v0, v1, blue); } }
}
// a wall ring with the same windows on every edge longer than minL
export function ringWalls(m, ring, y0, y1, win, { hi = true, minL = 3, pitch = 4 } = {}) { const R = ccw(ring); for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.1) continue; const n = L > minL ? Math.max(1, Math.round(L / pitch)) : 0; wall(m, a, b, y0, y1, win && n ? win(L, n) : [], { hi }); } }
// tree: simple rounded crown (stone pine / plane) for gardens
export function tree(m, x, z, h, r, seed = 1, hi = true) { let s = seed * 7919; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); m.set(M.PLAIN, 0x4a3a2a, 0); m.lathe([[0.22, 0], [0.14, h * 0.5]], 5, { cx: x, cz: z }); m.set(M.GRASS, [0.05 + rnd() * 0.02, 0.085 + rnd() * 0.02, 0.03], 0.1); for (let k = 0; k < (hi ? 5 : 1); k++) { const a = rnd() * 6.28, d = k ? r * 0.45 : 0, cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d, cy = h * (0.55 + 0.25 * rnd()), rr = r * (k ? 0.55 + 0.2 * rnd() : 0.8), p = rnd() * 9; m.grid((u, v) => { const A = u * 2 * PI, E = (v - 0.5) * PI, j = 1 + 0.16 * Math.sin(A * 3 + p) * Math.cos(E * 4 + p); return [cx + Math.sin(A) * Math.cos(E) * rr * j, cy + Math.sin(E) * rr * 0.85 * j, cz + Math.cos(A) * Math.cos(E) * rr * j]; }, hi ? 9 : 6, hi ? 6 : 3, { closeS: true }); } }
void clamp; void smooth; void Mesh;
