// FlightGear ground vehicles (.ac) -> flat triangle parts, AC3D frame (y up), metres. Used by pack_gse.mjs.
import path from 'path';
import { parseAC } from './fgac.mjs';
const mul = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
// -> [{ name, tex (absolute file | null), P, N, UV, C (linear rgb per vertex), A (alpha) }], unindexed triangles
export function loadParts(file, skip = null) {
  const ac = parseAC(file), dir = path.dirname(file), out = [];
  const walk = (o, R, T) => {
    const l = o.loc, t = [0, 1, 2].map((k) => T[k] + l[0] * R[k] + l[1] * R[3 + k] + l[2] * R[6 + k]);
    const r = o.rot ? mul(o.rot, R) : R; // row vectors
    if (o.verts.length && o.surfs.length && !(skip && skip.test(o.name))) out.push(part(o, r, t, ac.mats, dir));
    for (const k of o.kids) walk(k, r, t);
  };
  for (const o of ac.roots) walk(o, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0]);
  return out.filter((p) => p.P.length);
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function part(o, R, T, mats, dir) {
  const V = o.verts.map((v) => [0, 1, 2].map((k) => T[k] + v[0] * R[k] + v[1] * R[3 + k] + v[2] * R[6 + k]));
  const cosC = Math.cos(Math.min(o.crease || 61, 61) * Math.PI / 180), F = [], inc = V.map(() => []);
  for (const s of o.surfs) {
    if ((s.flags & 15) !== 0 || s.refs.length < 3) continue; // lines
    let nx = 0, ny = 0, nz = 0; // Newell
    for (let i = 0; i < s.refs.length; i++) { const a = V[s.refs[i][0]], b = V[s.refs[(i + 1) % s.refs.length][0]]; if (!a || !b) { nx = NaN; break; } nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-9)) continue;
    const f = { s, n: [nx / len, ny / len, nz / len], w: len, two: !!(s.flags & 32), smooth: !!(s.flags & 16) };
    F.push(f); for (const r of s.refs) inc[r[0]].push(f);
  }
  const P = [], N = [], UV = [], C = [], A = [];
  for (const f of F) {
    const m = mats[f.s.mat] || { rgb: [0.8, 0.8, 0.8], trans: 0 }, col = o.texture ? [1, 1, 1] : m.rgb.map(lin);
    const vs = f.s.refs.map(([i, u, v]) => {
      let n = f.n;
      if (f.smooth) { let a = 0, b = 0, c = 0; for (const g of inc[i]) { const d = g.n[0] * f.n[0] + g.n[1] * f.n[1] + g.n[2] * f.n[2]; if (d >= cosC) { a += g.n[0] * g.w; b += g.n[1] * g.w; c += g.n[2] * g.w; } } const l = Math.hypot(a, b, c) || 1; n = [a / l, b / l, c / l]; }
      return { p: V[i], n, uv: [u * o.texrep[0] + o.texoff[0], v * o.texrep[1] + o.texoff[1]] };
    });
    const put = (q, sgn) => { P.push(...q.p); N.push(q.n[0] * sgn, q.n[1] * sgn, q.n[2] * sgn); UV.push(...q.uv); C.push(...col); A.push(1 - m.trans); };
    for (let i = 1; i + 1 < vs.length; i++) { for (const q of [vs[0], vs[i], vs[i + 1]]) put(q, 1); if (f.two) for (const q of [vs[0], vs[i + 1], vs[i]]) put(q, -1); }
  }
  return { name: o.name, tex: o.texture ? path.join(dir, path.basename(o.texture)) : null, P, N, UV, C, A };
}
