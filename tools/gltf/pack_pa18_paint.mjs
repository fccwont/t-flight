// The present paints of the PA-18 on the new body. The repaints of the older FlightGear Piper-PA-18 (Brett Harrison, GPL-2.0+) are drawn as plain
// side views, wing plans and a tailplane plan; every texel of the new exterior sheet looks its colour up there by its place on the aircraft.
// Panel lines, vents and dirt come from the new sheet: the lightest of the source's four paints at each texel, which also takes its own trim away.
import { fg, newell, tri } from './pack_pa18_lib.mjs';

const SIDE = /^(fuselage_p18|fuselage_p18_solid|door|nose_p18|rudder_p18|window_(l|r|rear_l|rear_r)_1|window_strut_[lr]|beaconMount_p18)$/, PLAN = /^(wing_[lr]_p18|aileron_[lr]|flaps_p18|fuelcap_[lr]_p18|navLight(Left|Right)_p18)$/, TAIL = /^(elevator_p18|tailplane_p18)$/;
// place on the new body -> place on the old one (nose to tail within 3 cm); the taller, more tapered cowling is fitted to the old side view
const TOP = [[-3.31, 0.043, -0.059], [-3.24, 0.131, 0.052], [-3.0, 0.152, 0.096], [-2.58, 0.182, 0.15], [-2.46, 0.19, 0.093], [-2.4, 0.194, 0.068], [-2.34, 0.157, 0.049], [-2.22, 0.094, 0.025], [-2.1, -0.009, -0.009]], LOW = [[-3.31, -0.16, -0.272], [-3.24, -0.26, -0.379], [-3.12, -0.35, -0.46], [-2.94, -0.399, -0.467], [-2.58, -0.498, -0.533], [-2.4, -0.542, -0.565], [-2.1, -0.599, -0.62], [-1.9, -0.63, -0.63]];
const at = (T, x, k) => { if (x <= T[0][0]) return T[0][k]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return T[i - 1][k] + ((x - T[i - 1][0]) / (T[i][0] - T[i - 1][0])) * (T[i][k] - T[i - 1][k]); return T.at(-1)[k]; };
export function toOld(p) {
  const x = -1.95 + 0.9878 * p[0], y = p[1] * 1.007; let z = p[2] + 0.505; const zc = -0.19, b = 0.1, t = 0.05; // (stripes and lettering lie in this band and keep their height)
  if (x < -2.1 && z > zc + b + t) z = zc + b + t + ((z - zc - b - t) * Math.max(0.005, at(TOP, x, 2) - zc - b - t)) / Math.max(0.01, at(TOP, x, 1) - zc - b - t); else if (x < -1.9 && z < zc - b) z = zc - b + ((z - zc + b) * (at(LOW, x, 2) - zc + b)) / Math.min(-0.03, at(LOW, x, 1) - zc + b);
  return [x, y, z];
}
// old picture coordinates (pixels of 2048, from the top left)
const NOSE = [217.4, 1293.9, 1718.9, 942.6, 1397.6], TAILP = [207.5, 1267.8, 1720.1, 968.7, 1395.2], side = (p) => { const f = Math.max(0, Math.min(1, (p[0] + 2.95) / 0.75)), c = NOSE.map((v, i) => v + (TAILP[i] - v) * f); return p[1] < 0 ? [c[0] * p[0] + c[1], 2048 - c[0] * p[2] - c[2]] : [-c[0] * p[0] + c[3], 2048 - c[0] * p[2] - c[4]]; }; // (cowling and fuselage are drawn at slightly different scales)
const plan = (p, up) => (up ? [136.2 * p[1] + 761.8, 2048 + 134.8 * p[0] - 909.4] : [-136.2 * p[1] + 762.1, 2048 + 135.6 * p[0] - 608.6]), tail = (p, up) => [up ? 161.7 * p[1] + 305.1 : -161.7 * p[1] + 851.3, 2048 + 161.7 * p[0] - 865.7];

// groups of the other parts, by name
export const GROUP = { free: 0, trim: 1, body: 2, strut: 4, leg: 5, wheel: 6, spinner: 7, prop: 8, bare: 9 };
const group = (n) => (SIDE.test(n) || PLAN.test(n) || TAIL.test(n) ? 2 : /^strut_/.test(n) ? 4 : /^(axle|suspension|wheel_strut)/.test(n) ? 5 : /^(tyre_|tail_wheel)/.test(n) ? 6 : n === 'propeller_0_p18' ? 7 : n === 'propeller_1_p18' ? 8 : /^(antenna|exhaust|oilfilter|oil_rad|tail_spring|navLight|Beacon|brake_cable|cable|pitot)/.test(n) ? 9 : 1);

// triangle by triangle over the sheet: fn(j, a, b, d, inside) for every texel up to G pixels outside
export function cover(S, W, H, G, fn) {
  const [A, B, D] = S, det = (B[0] - A[0]) * (D[1] - A[1]) - (D[0] - A[0]) * (B[1] - A[1]); if (Math.abs(det) < 1e-6) return; const hA = Math.abs(det) / Math.hypot(D[0] - B[0], D[1] - B[1]), hB = Math.abs(det) / Math.hypot(D[0] - A[0], D[1] - A[1]), hD = Math.abs(det) / Math.hypot(B[0] - A[0], B[1] - A[1]);
  const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], D[0]) - G)), x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], D[0]) + G)), y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], D[1]) - G)), y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], D[1]) + G));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const b = ((x + 0.5 - A[0]) * (D[1] - A[1]) - (D[0] - A[0]) * (y + 0.5 - A[1])) / det, d = ((B[0] - A[0]) * (y + 0.5 - A[1]) - (x + 0.5 - A[0]) * (B[1] - A[1])) / det, a = 1 - b - d, out = Math.max(0, -a * hA, -b * hB, -d * hD); if (out <= G) fn(y * W + x, a, b, d, out); }
}
// -> own: group of each texel; U, V: place on the old sheet (1/16 pixel); body parts are written first and win
export function trace(list, W, H) {
  const n = W * H, clear = new Uint8Array(n), own = new Uint8Array(n), U = new Uint16Array(n), V = new Uint16Array(n), near = new Float32Array(n).fill(9), G = 2.6;
  for (const body of [true, false]) for (const { o, loc } of list) { const g = group(o.name); if ((g === 2) !== body) continue; const look = SIDE.test(o.name) ? 0 : PLAN.test(o.name) ? 1 : 2;
    for (const s of o.surfs) { if (s.flags & 15 || s.seal) continue; const r = tri(o, loc, s); for (let i = 0; i < r.length; i += 3) { const Q = [r[i], r[i + 1], r[i + 2]], P = Q.map((q) => fg(o.verts[q[0]], loc)), nn = body && newell(P); if (body && !nn) continue;
      cover(Q.map((q) => [q[1] * W, (1 - q[2]) * H]), W, H, G, (j, a, b, d, out) => { if (!body && own[j] === 2 && near[j] < 1.5) return; if (out >= near[j]) return; near[j] = out; own[j] = g; if (!body) return; const p = toOld([0, 1, 2].map((k) => P[0][k] * a + P[1][k] * b + P[2][k] * d - (k ? 0 : s.back || 0))); if (look === 0 && p[0] > -2.32 && p[0] < -2.05 && p[2] > -0.125 && p[2] < -0.045) clear[j] = 1; else if (o.name === 'nose_p18' && !s.back) { const q = [0, 1, 2].map((k) => P[0][k] * a + P[1][k] * b + P[2][k] * d); if (q[0] > -1.045 && q[0] < -0.955 && Math.abs(q[1]) > 0.28 && q[2] > -0.52 && q[2] < -0.455) clear[j] = 2; } const c = look === 0 ? side(p) : look === 1 ? plan(p, nn[2] > 0) : tail(p, nn[2] > 0); U[j] = Math.max(0, Math.min(2047, c[0])) * 16; V[j] = Math.max(0, Math.min(2047, c[1])) * 16; }); } } }
  return { own, U, V, clear }; // clear: 1 = the source's maker's plate on the cowling (the older paints have their own lettering), 2 = a black triangle painted there
}
// parts with a new unwrapping: their texels are read from the source's picture through the old corners. src: Map surface -> [[u, v]]
export function bake(out, W, H, list, src, raw, S) {
  const n = W * H, near = new Float32Array(n).fill(9);
  for (const { o, loc } of list) for (const s of o.surfs) { const old = src.get(s); if (!old) continue; const at = new Map(s.refs.map((q, i) => [q, old[i]])), r = tri(o, loc, s); for (let i = 0; i < r.length; i += 3) { const Q = [r[i], r[i + 1], r[i + 2]], T = Q.map((q) => at.get(q)); cover(Q.map((q) => [q[1] * W, (1 - q[2]) * H]), W, H, 2.6, (j, a, b, d, far) => { if (far >= near[j]) return; near[j] = far; const x = Math.max(0, Math.min(S - 1.01, (T[0][0] * a + T[1][0] * b + T[2][0] * d) * S - 0.5)), y = Math.max(0, Math.min(S - 1.01, (1 - T[0][1] * a - T[1][1] * b - T[2][1] * d) * S - 0.5)), x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, A = (y0 * S + x0) * 3, B = A + S * 3; for (let k = 0; k < 3; k++) out[j * 3 + k] = (raw[A + k] * (1 - fx) + raw[A + 3 + k] * fx) * (1 - fy) + (raw[B + k] * (1 - fx) + raw[B + 3 + k] * fx) * fy; }); } }
}

// texels outside ok take the mean of their neighbours inside, n steps outwards
export function spread(d, ok, w, h, n) { for (let it = 0; it < n; it++) { const add = []; for (let j = 0; j < w * h; j++) { if (ok[j]) continue; const x = j % w; let c = 0, r = 0, g = 0, b = 0; for (const k of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (k >= 0 && k < w * h && ok[k]) { c++; r += d[k * 3]; g += d[k * 3 + 1]; b += d[k * 3 + 2]; } if (c) add.push(j, r / c, g / c, b / c); } if (!add.length) return; for (let i = 0; i < add.length; i += 4) { ok[add[i]] = 1; for (let k = 0; k < 3; k++) d[add[i] * 3 + k] = add[i + 1 + k]; } } }

const lum = (d, i) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2], mode = (d, n, ok) => { const h = new Float64Array(256); for (let j = 0; j < n; j += 3) if (ok(j)) h[Math.round(lum(d, j * 3))]++; let m = 60; for (let i = 60; i < 256; i++) if (h[i] > h[m]) m = i; return m; };
// relative lightness over several paints of the same drawing, 200 = 1
export function shade(sheets, n, ok) { const base = sheets.map((d) => mode(d, n, ok)), S = new Uint8Array(n); for (let j = 0; j < n; j++) { let m = 0; for (let k = 0; k < sheets.length; k++) { const q = lum(sheets[k], j * 3) / base[k]; if (q > m) m = q; } S[j] = Math.min(255, m * 200); } return S; }
// the airbrushed shadows of the old sheets, from those that show their plain base coat at this place
export function airbrush(sheets, n, ok) {
  const B = sheets.map((d) => { const L = mode(d, n, ok), c = [0, 0, 0]; let k = 0; for (let j = 0; j < n; j += 7) if (ok(j) && Math.abs(lum(d, j * 3) - L) < 1.5) { k++; for (let i = 0; i < 3; i++) c[i] += d[j * 3 + i]; } return { L, c: c.map((v) => v / k / L) }; }), S = new Uint8Array(n);
  for (let j = 0; j < n; j++) { let m = 0, a = 0, w = 0; for (let k = 0; k < sheets.length; k++) { const d = sheets[k], l = lum(d, j * 3), q = l / B[k].L; if (q > m) m = q; if (l > 30 && Math.abs(d[j * 3] / l - B[k].c[0]) + Math.abs(d[j * 3 + 2] / l - B[k].c[2]) < 0.16 && q < 1.04) { a += q; w++; } } S[j] = Math.min(200, (w ? a / w : m) * 200); }
  return S;
}
// what is left of the source's lightning bolt where the fourth paint has its own line: whole dark patches that another paint shows light
export function unbolt(S, first, other, own, W, H) {
  const n = W * H, b0 = mode(first, n, (j) => own[j] === 2), b1 = mode(other, n, (j) => own[j] === 2), D = new Uint8Array(n); for (let j = 0; j < n; j++) if (own[j] === 2 && lum(first, j * 3) < 0.5 * b0) D[j] = 1; let count = 0;
  for (let i = 0; i < n; i++) { if (D[i] !== 1) continue; const st = [i], all = []; D[i] = 2; while (st.length) { const j = st.pop(); all.push(j); const x = j % W; for (const k of [x ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) if (k >= 0 && k < n && D[k] === 1) { D[k] = 2; st.push(k); } } if (all.length < 300) continue; let light = 0; for (const j of all) if (lum(other, j * 3) > 0.8 * b1) light++; if (light < 0.55 * all.length) continue; count++; for (const j of all) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const k = j + dy * W + dx; if (k >= 0 && k < n && S[k] < 196) S[k] = 196; } }
  return count;
}
// an old sheet without its airbrushed shadows: divided by the common lightness of all five, thin dark lines filled from the sides
export function flat(d, Sh, w, h) {
  const n = w * h, out = Buffer.alloc(n * 3), ok = new Uint8Array(n); for (let j = 0; j < n; j++) if (Sh[j] > 116) { ok[j] = 1; const f = 200 / Math.min(200, Sh[j]); for (let k = 0; k < 3; k++) out[j * 3 + k] = Math.min(255, d[j * 3 + k] * f); }
  for (let it = 0; it < 14; it++) { const add = []; for (let j = w; j < n - w; j++) { if (ok[j]) continue; let c = 0, r = 0, g = 0, b = 0; for (const k of [j - 1, j + 1, j - w, j + w]) if (ok[k]) { c++; r += out[k * 3]; g += out[k * 3 + 1]; b += out[k * 3 + 2]; } if (c) add.push(j, r / c, g / c, b / c); } for (let i = 0; i < add.length; i += 4) { ok[add[i]] = 1; for (let k = 0; k < 3; k++) out[add[i] * 3 + k] = add[i + 1 + k]; } if (!add.length) break; }
  return out;
}
// one finished sheet. plain: the source's yellow sheet, metal: the one with the bare metal propeller; col: { base, leg, strut, wheel, spinner }; old: flat sheet of 2048 px or null (= the source's own trim on our yellow)
export function paintOne({ own, U, V, clear }, S, plain, metal, n, old, col) {
  const out = Buffer.alloc(n * 3), w = 2048, b0 = mode(plain, n, (j) => own[j] === 2), pick = [col.base, col.base, col.base, col.base, col.strut || col.base, col.leg || col.base, col.wheel || col.base, col.spinner || col.base, col.base, col.base];
  for (let j = 0; j < n; j++) {
    const i = j * 3, g = own[j], src = g === 8 ? metal : plain, r = src[i], gr = src[i + 1], b = src[i + 2], L = 0.3 * r + 0.59 * gr + 0.11 * b, yellow = r > 110 && r - b > 0.42 * r && gr > r * 0.6, q = clear[j] === 2 || (old && clear[j]) ? 0.985 : S[j] / 200, f = 1 - 0.7 * (1 - Math.min(1.02, q)); let R, Gc, B;
    const m = g === 2 ? Math.min(1, Math.max(0, (q - 0.42) / 0.22)) : 0;
    if (!old && clear[j] === 2) { for (let k = 0; k < 3; k++) out[i + k] = col.base[k] * f; continue; }
    if (old && m > 0) { const x = U[j] / 16 - 0.5, y = V[j] / 16 - 0.5, x0 = Math.max(0, Math.min(w - 2, Math.floor(x))), y0 = Math.max(0, Math.min(w - 2, Math.floor(y))), fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0)), a = (y0 * w + x0) * 3, c = a + w * 3, t = (k) => ((old[a + k] * (1 - fx) + old[a + 3 + k] * fx) * (1 - fy) + (old[c + k] * (1 - fx) + old[c + 3 + k] * fx) * fy) * f * m + L * (1 - m); R = t(0); Gc = t(1); B = t(2); }
    // the source's black flash on our yellow: its share follows the lightness, so that the soft edge stays
    else if (!old && g === 2 && !(L > 60 && r - b < 0.25 * r)) { const t = Math.max(0, Math.min(1, (L / b0 / Math.max(0.1, S[j] / 200) - 0.16) / 0.7)), l = Math.min(L, 30) * 0.9 * (1 - t); R = col.base[0] * f * t + l; Gc = col.base[1] * f * t + l; B = col.base[2] * f * t + l * 1.02; }
    else if (yellow || (old && g === 7)) { const c = pick[g]; R = c[0] * f; Gc = c[1] * f; B = c[2] * f; }
    else { const k = b > r * 1.06 ? 1 : 0, l = g === 6 ? L * 0.62 : L < 150 ? L * 0.9 : L; R = k ? l : r; Gc = k ? l : gr; B = k ? l * 1.02 : b; } // (the source paints its blacks navy)
    out[i] = Math.min(255, R); out[i + 1] = Math.min(255, Gc); out[i + 2] = Math.min(255, B);
  }
  return out;
}
