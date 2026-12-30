// Moving parts cut out of a skin: every triangle is divided at the given planes, points on a shared edge come out the same on both
// sides. f: functions of a point, inside = all of them > 0. Called from su35_ext.mjs (leading-edge flaps, longer flaperons).
import { read, put } from './su35_mesh.mjs';
const EPS = 2e-5, nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, low = (a, b) => { for (let k = 0; k < 3; k++) if (Math.abs(a[k] - b[k]) > 1e-9) return a[k] < b[k]; return true; };
function clip(P, f) {
  const D = P.map((v) => { const d = f(v.p); return Math.abs(d) < EPS ? 0 : d; }), I = [], O = []; for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length, a = P[i], b = P[j], da = D[i], db = D[j]; if (da >= 0) I.push(a); if (da <= 0) O.push(a); if (da * db < 0) { const [u, v, du, dv] = low(a.p, b.p) ? [a, b, da, db] : [b, a, db, da], t = du / (du - dv), mix = (x, y) => x.map((q, k) => q + (y[k] - q) * t), c = { p: mix(u.p, v.p), n: nrm(mix(u.n, v.n)), u: u.u && mix(u.u, v.u) }; I.push(c); O.push(c); } }
  const full = (L) => (L.length > 2 && L.some((v) => Math.abs(f(v.p)) >= EPS) ? L : null); return [full(I), full(O)];
}
const fan = (P) => P.slice(1, -1).map((v, i) => [P[0], v, P[i + 2]]);
// box: |x| from, to, z from, to; y: only triangles that lie wholly between these heights (keeps pylons out of it)
export function carve(doc, prims, { sx, f, box, y }) {
  const part = []; for (const p of prims) { const rest = []; let hit = 0; for (const t of read(p)) { const X = t.map((v) => v.p[0] * sx), Y = t.map((v) => v.p[1]), Z = t.map((v) => v.p[2]); if (Math.max(...X) <= box[0] || Math.min(...X) >= box[1] || Math.max(...Z) <= box[2] || Math.min(...Z) >= box[3] || Math.min(...Y) < y[0] || Math.max(...Y) > y[1]) { rest.push(t); continue; } let q = t; const out = []; for (const g of f) { const [a, b] = clip(q, g); if (b) out.push(b); q = a; if (!q) break; } if (!q) { rest.push(t); continue; } hit++; part.push(...fan(q)); for (const o of out) rest.push(...fan(o)); } if (hit) put(doc, p, rest); }
  return part;
}
// corners of the part that lie on plane g
const on = (T, g) => { const M = new Map(); for (const t of T) for (const v of t) if (Math.abs(g(v.p)) < 6e-5) M.set(v.p.map((x) => Math.round(x * 2e4)).join(), v); return [...M.values()]; };
const tri = (a, b, c, n, u) => { const e = b.map((x, k) => x - a[k]), f = c.map((x, k) => x - a[k]), m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], P = m[0] * n[0] + m[1] * n[1] + m[2] * n[2] >= 0 ? [a, b, c] : [a, c, b]; return P.map((p) => ({ p: [...p], n, u })); };
// end face: section of the part on plane g, seen from direction n
export function face(T, g, n) { const L = on(T, g); if (L.length < 3) return []; const m = [0, 1, 2].map((k) => L.reduce((a, v) => a + v.p[k], 0) / L.length), S = L.sort((a, b) => Math.atan2(a.p[1] - m[1], a.p[2] - m[2]) - Math.atan2(b.p[1] - m[1], b.p[2] - m[2])), u = S.reduce((a, v) => (v.p[1] > a.p[1] ? v : a)).u, o = []; for (let i = 1; i < S.length - 1; i++) o.push(tri(S[0].p, S[i].p, S[i + 1].p, n, u)); return o; }
// wall along the cut between lower and upper skin, seen from direction n
export function wall(T, g, n) {
  const L = on(T, g), X = [...new Set(L.map((v) => Math.round(Math.abs(v.p[0]) * 1e4) / 1e4))].sort((a, b) => a - b); if (X.length < 2) return []; const near = L.map((v) => [Math.abs(v.p[0]), v]), mid = (x) => { const c = near.filter(([q]) => Math.abs(q - x) < 0.6).map(([, v]) => v.p[1]); return (Math.min(...c) + Math.max(...c)) / 2; }, U = near.filter(([x, v]) => v.p[1] > mid(x)).sort((a, b) => a[0] - b[0]), D = near.filter(([x, v]) => v.p[1] <= mid(x)).sort((a, b) => a[0] - b[0]);
  const at = (Q, x) => { let i = Q.findIndex(([q]) => q >= x - 1e-6); if (i < 0) return Q[Q.length - 1][1].p; if (i === 0) return Q[0][1].p; const [x0, a] = Q[i - 1], [x1, b] = Q[i], t = x1 > x0 ? (x - x0) / (x1 - x0) : 0; return a.p.map((q, k) => q + (b.p[k] - q) * t); }; if (!U.length || !D.length) return [];
  const o = []; for (let i = 1; i < X.length; i++) { const a = at(D, X[i - 1]), b = at(U, X[i - 1]), c = at(U, X[i]), d = at(D, X[i]), u = U[0][1].u; o.push(tri(a, b, c, n, u), tri(a, c, d, n, u)); } return o;
}
// highest point of the part on plane g next to |x|
export const topAt = (T, g, x) => on(T, g).filter((v) => Math.abs(Math.abs(v.p[0]) - x) < 0.05).reduce((a, v) => (a && a.p[1] > v.p[1] ? a : v), null)?.p;
// triangles divided at plane f(point) = 0 -> [side where f > 0, the other side]
export function divide(T, f) { const a = [], b = []; for (const t of T) { const [i, o] = clip(t, f); if (i) a.push(...fan(i)); if (o) b.push(...fan(o)); } return [a, b]; }
