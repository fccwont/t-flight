// Small modelling kit for tools/gltf/make_g120tp.mjs (copy of sf50/geom.mjs): smooth curves, lofts, implicit cuts, lathes, tubes, glb writing helpers.
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;

// monotone cubic through [x, y] points
export function pchip(pts) {
  const n = pts.length, x = pts.map((p) => p[0]), y = pts.map((p) => p[1]), h = [], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { h[i] = x[i + 1] - x[i]; d[i] = (y[i + 1] - y[i]) / h[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (3 * (h[i - 1] + h[i])) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i]);
  return (X) => {
    if (X <= x[0]) return y[0]; if (X >= x[n - 1]) return y[n - 1];
    let i = 0; while (X > x[i + 1]) i++;
    const t = (X - x[i]) / h[i], a = t * t * (3 - 2 * t), b = t * t * t;
    return y[i] * (1 - a) + y[i + 1] * a + h[i] * (m[i] * (t - 2 * t * t + b) + m[i + 1] * (b - t * t));
  };
}
// curvature-continuous version: tabulate pchip in q = map(x), gaussian-smooth it (odd reflection at the ends keeps end values)
export function fair(pts, map = (x) => x, sigma = 0.012, N = 1400) {
  const f = pchip(pts.map(([x, y]) => [map(x), y])), q0 = map(pts[0][0]), q1 = map(pts[pts.length - 1][0]), dq = (q1 - q0) / N;
  const T = Array.from({ length: N + 1 }, (_, i) => f(q0 + i * dq)), R = Math.ceil((3.5 * sigma) / dq), w = [];
  let W = 0; for (let k = -R; k <= R; k++) { const g = Math.exp(-0.5 * ((k * dq) / sigma) ** 2); w.push(g); W += g; }
  const at = (i) => (i < 0 ? 2 * T[0] - T[-i] : i > N ? 2 * T[N] - T[2 * N - i] : T[i]);
  const S = T.map((_, i) => { let s = 0; for (let k = -R; k <= R; k++) s += w[k + R] * at(i + k); return s / W; });
  return (x) => { const u = clamp((map(x) - q0) / dq, 0, N), i = Math.min(N - 1, Math.floor(u)), t = u - i;
    const p0 = S[Math.max(0, i - 1)], p1 = S[i], p2 = S[i + 1], p3 = S[Math.min(N, i + 2)];
    return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))); };
}

export const mesh = () => ({ P: [], N: [], U: [], I: [], X: [] }); // X = a free per-vertex scalar used by the cuts
export const vert = (m, p, n, u, x = 0) => { m.P.push(p); m.N.push(n); m.U.push(u); m.X.push(x); return m.P.length - 1; };

// parametric surface fn(i/nu, j/nv) -> point on a grid; analytic-quality normals from central differences of fn
export function surface(us, vs, fn, { uv = (u, v) => [u, v], flip = false, x = () => 0, eps = 1e-3, normal } = {}) {
  const m = mesh(), nu = us.length, nv = vs.length;
  const u0 = us[0], u1 = us[nu - 1], v0 = vs[0], v1 = vs[nv - 1], eu = eps * (u1 - u0), ev = eps * (v1 - v0);
  for (const u of us) for (const v of vs) {
    const p = fn(u, v);
    let n;
    if (normal) n = normal(u, v);
    else {
      let a = V.sub(fn(u + eu, v), fn(u - eu, v)), b = V.sub(fn(u, v + ev), fn(u, v - ev));
      if (V.len(a) < 1e-9 || V.len(b) < 1e-9) { const uu = u + (u < (u0 + u1) / 2 ? 4 : -4) * eu; a = V.sub(fn(uu + eu, v), fn(uu - eu, v)); b = V.sub(fn(uu, v + ev), fn(uu, v - ev)); }
      n = V.norm(V.cross(a, b));
    }
    vert(m, p, flip ? V.mul(n, -1) : n, uv(u, v), x(u, v));
  }
  for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) {
    const a = i * nv + j, b = a + nv, c = b + 1, d = a + 1;
    const push = (p, q, r) => { if (V.len(V.cross(V.sub(m.P[q], m.P[p]), V.sub(m.P[r], m.P[p]))) > 1e-12) m.I.push(...(flip ? [p, r, q] : [p, q, r])); };
    push(a, b, c); push(a, c, d);
  }
  return m;
}
export function append(m, ...ms) { for (const o of ms) { const b = m.P.length; for (const k of ['P', 'N', 'U', 'X']) for (const v of o[k]) m[k].push(v); for (const i of o.I) m.I.push(i + b); } return m; }
export const join = (...ms) => append(mesh(), ...ms);
export function xform(m, f, fn = null) { // point map + normal map (rigid / mirror)
  const o = mesh(); o.P = m.P.map(f); o.N = m.N.map(fn || ((n) => n)); o.U = m.U; o.X = m.X; o.I = [...m.I]; return o;
}
export const flip = (m) => { const o = mesh(); o.P = m.P; o.U = m.U; o.X = m.X; o.N = m.N.map((n) => V.mul(n, -1)); for (let i = 0; i < m.I.length; i += 3) o.I.push(m.I[i], m.I[i + 2], m.I[i + 1]); return o; };
export const mirrorX = (m) => { const o = flip(xform(m, (p) => [-p[0], p[1], p[2]])); o.N = m.N.map((n) => [-n[0], n[1], n[2]]); return o; };
export const translate = (m, t) => xform(m, (p) => V.add(p, t));
export function rotAxis(a, ang) { // rotation matrix (function) about unit axis a
  const [x, y, z] = V.norm(a), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  return (p) => [(t * x * x + c) * p[0] + (t * x * y - s * z) * p[1] + (t * x * z + s * y) * p[2], (t * x * y + s * z) * p[0] + (t * y * y + c) * p[1] + (t * y * z - s * x) * p[2], (t * x * z - s * y) * p[0] + (t * y * z + s * x) * p[1] + (t * z * z + c) * p[2]];
}
export const rotate = (m, a, ang, c = [0, 0, 0]) => { const R = rotAxis(a, ang); return xform(m, (p) => V.add(c, R(V.sub(p, c))), R); };

// cut along f = 0 (f(p, n, u, x)); [f < 0 part, f >= 0 part]
export function split(m, f) {
  const F = m.P.map((p, i) => { const v = f(p, m.N[i], m.U[i], m.X[i]); return Math.abs(v) < 1e-7 ? 1e-7 : v; });
  const out = [mesh(), mesh()], maps = [new Map(), new Map()], cache = [new Map(), new Map()];
  const vtx = (k, i) => { let j = maps[k].get(i); if (j === undefined) { j = vert(out[k], m.P[i], m.N[i], m.U[i], m.X[i]); maps[k].set(i, j); } return j; };
  const cut = (k, a, b) => { if (a > b) [a, b] = [b, a]; const key = a * 4194304 + b; let j = cache[k].get(key); if (j === undefined) {
    const t = F[a] / (F[a] - F[b]); j = vert(out[k], V.lerp(m.P[a], m.P[b], t), V.norm(V.lerp(m.N[a], m.N[b], t)), [mix(m.U[a][0], m.U[b][0], t), mix(m.U[a][1], m.U[b][1], t)], mix(m.X[a], m.X[b], t)); cache[k].set(key, j); } return j; };
  for (let i = 0; i < m.I.length; i += 3) {
    const T = [m.I[i], m.I[i + 1], m.I[i + 2]], s = T.map((v) => (F[v] < 0 ? 0 : 1));
    if (s[0] === s[1] && s[1] === s[2]) { out[s[0]].I.push(...T.map((v) => vtx(s[0], v))); continue; }
    let o = s[0] !== s[1] && s[0] !== s[2] ? 0 : s[1] !== s[0] && s[1] !== s[2] ? 1 : 2; // the odd one out
    const a = T[o], b = T[(o + 1) % 3], c = T[(o + 2) % 3], ka = s[o], kb = 1 - ka;
    out[ka].I.push(vtx(ka, a), cut(ka, a, b), cut(ka, a, c));
    const ab = cut(kb, a, b), ac = cut(kb, a, c);
    out[kb].I.push(ab, vtx(kb, b), vtx(kb, c), ab, vtx(kb, c), ac);
  }
  return out;
}
export function boundary(m) { // directed boundary edges (position-welded)
  const key = (p) => `${Math.round(p[0] * 2e4)},${Math.round(p[1] * 2e4)},${Math.round(p[2] * 2e4)}`, id = m.P.map(key), E = new Map();
  for (let i = 0; i < m.I.length; i += 3) for (let k = 0; k < 3; k++) { const a = m.I[i + k], b = m.I[i + ((k + 1) % 3)]; if (id[a] === id[b]) continue; const r = id[b] + '|' + id[a]; if (E.has(r)) E.delete(r); else E.set(id[a] + '|' + id[b], [a, b]); }
  return [...E.values()];
}
// strip along the boundary of m going to p - n * d (reveals, door edges, panel thickness); keep(p) selects edges
export function rim(m, d, keep = () => true) {
  const o = mesh();
  for (const [a, b] of boundary(m)) {
    if (!keep(m.P[a]) || !keep(m.P[b])) continue;
    const A = m.P[a], B = m.P[b], A2 = V.sub(A, V.mul(m.N[a], d)), B2 = V.sub(B, V.mul(m.N[b], d));
    const n = V.norm(V.cross(V.sub(B, A), m.N[a])), k = vert(o, A, n, m.U[a]);
    vert(o, B, n, m.U[b]); vert(o, B2, n, m.U[b]); vert(o, A2, n, m.U[a]);
    o.I.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  // smooth the strip normals along the edge
  const S = new Map(), key = (p) => p.map((v) => Math.round(v * 2e4)).join();
  o.P.forEach((p, i) => { const k = key(p); S.set(k, V.add(S.get(k) || [0, 0, 0], o.N[i])); });
  o.N = o.P.map((p, i) => { const n = V.norm(S.get(key(p))); return V.dot(n, o.N[i]) > 0.8 ? n : o.N[i]; });
  return o;
}
export const inset = (m, d) => { const o = xform(m, (p) => p); o.P = m.P.map((p, i) => V.sub(p, V.mul(m.N[i], d))); return o; };
// skin piece with thickness: outer, inner (returned separately so the inside can have its own material) + rim
export const thick = (m, d) => ({ outer: m, inner: join(flip(inset(m, d)), rim(m, d)) });

// surface of revolution: prof [[along, radius], ...] about axis a from c; smooth normals except where |angle| is sharp
export function lathe(prof, c, a, seg = 32, { uv = null, arc = Math.PI * 2, crease = 0.6 } = {}) {
  a = V.norm(a); const r0 = V.norm(V.cross(Math.abs(a[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], a)), r1 = V.cross(a, r0), m = mesh();
  const segN = []; for (let i = 0; i < prof.length - 1; i++) { const d = [prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]], l = Math.hypot(...d) || 1; segN.push([-d[1] / l, d[0] / l]); }
  let L = 0;
  for (let i = 0; i < prof.length - 1; i++) {
    const avg = (p, q) => { if (!p) return q; if (!q) return p; if (p[0] * q[0] + p[1] * q[1] < Math.cos(crease)) return null; const s = [p[0] + q[0], p[1] + q[1]], l = Math.hypot(...s) || 1; return [s[0] / l, s[1] / l]; };
    const n0 = avg(segN[i - 1], segN[i]) || segN[i], n1 = avg(segN[i], segN[i + 1]) || segN[i], base = m.P.length;
    const L2 = L + Math.hypot(prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]);
    for (const [q, n, l] of [[prof[i], n0, L], [prof[i + 1], n1, L2]]) for (let j = 0; j <= seg; j++) {
      const t = (j / seg) * arc, d = V.add(V.mul(r0, Math.cos(t)), V.mul(r1, Math.sin(t)));
      vert(m, V.add(c, V.add(V.mul(a, q[0]), V.mul(d, q[1]))), V.norm(V.add(V.mul(a, n[0]), V.mul(d, n[1]))), uv ? uv(j / seg, l) : [j / seg, l]);
    }
    for (let j = 0; j < seg; j++) { const p = base + j, q = p + seg + 1; if (prof[i][1] > 1e-7) m.I.push(p, q + 1 - 0, p + 1); if (prof[i + 1][1] > 1e-7) m.I.push(p, q, q + 1); }
    L = L2;
  }
  // orientation check: geometric normal must agree with the shading normal
  if (m.I.length) { let s = 0; for (let i = 0; i < m.I.length; i += 3) { const [p, q, r] = [m.I[i], m.I[i + 1], m.I[i + 2]]; s += V.dot(V.cross(V.sub(m.P[q], m.P[p]), V.sub(m.P[r], m.P[p])), m.N[p]); } if (s < 0) for (let i = 0; i < m.I.length; i += 3) [m.I[i + 1], m.I[i + 2]] = [m.I[i + 2], m.I[i + 1]]; }
  return m;
}
export const rod = (a, b, r0, r1 = r0, seg = 16, bev = 0.12) => { const d = V.sub(b, a), L = V.len(d), e0 = Math.min(r0 * bev, L / 3), e1 = Math.min(r1 * bev, L / 3); return lathe([[0, 0], [0, r0 - e0], [e0, r0], [L - e1, r1], [L, r1 - e1], [L, 0]], a, d, seg, { crease: 0.9 }); };
// tube along a smooth path (Catmull-Rom through pts), section = [[x, y]] closed or circle radius
export function tube(pts, r, seg = 12, div = 8, { sect = null, up = [0, 1, 0], caps = true, r2 = null } = {}) {
  const C = [], n = pts.length, g = (i) => pts[clamp(i, 0, n - 1)];
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < div; k++) { const t = k / div, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); C.push([0, 1, 2].map((j) => b[j] + 0.5 * t * (c[j] - a[j] + t * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j] + t * (3 * (b[j] - c[j]) + d[j] - a[j]))))); }
  C.push(pts[n - 1]);
  const S = sect || Array.from({ length: seg }, (_, i) => [Math.cos((i / seg) * 2 * Math.PI), Math.sin((i / seg) * 2 * Math.PI)]), ns = S.length, m = mesh();
  let len = 0;
  C.forEach((p, i) => {
    const t = V.norm(V.sub(C[Math.min(i + 1, C.length - 1)], C[Math.max(i - 1, 0)])), x = V.norm(V.cross(up, t)), y = V.cross(t, x), R = r2 == null ? r : mix(r, r2, i / (C.length - 1));
    if (i) len += V.len(V.sub(p, C[i - 1]));
    for (let j = 0; j <= ns; j++) { const a = S[j % ns], b = S[(j + 1) % ns], z = S[(j - 1 + ns) % ns], tn = [b[0] - z[0], b[1] - z[1]], l = Math.hypot(...tn) || 1; vert(m, V.add(p, V.add(V.mul(x, a[0] * R), V.mul(y, a[1] * R))), V.norm(V.add(V.mul(x, tn[1] / l), V.mul(y, -tn[0] / l))), [j / ns, len]); }
  });
  for (let i = 0; i < C.length - 1; i++) for (let j = 0; j < ns; j++) { const a = i * (ns + 1) + j, b = a + ns + 1; m.I.push(a, a + 1, b + 1, a, b + 1, b); }
  if (caps) for (const e of [0, C.length - 1]) { const t = V.norm(V.sub(C[Math.min(e + 1, C.length - 1)], C[Math.max(e - 1, 0)])), nn = e ? t : V.mul(t, -1), c = vert(m, C[e], nn, [0, 0]); for (let j = 0; j <= ns; j++) vert(m, m.P[e * (ns + 1) + j], nn, [0, 0]); for (let j = 0; j < ns; j++) m.I.push(c, ...(e ? [c + j + 1, c + j + 2] : [c + j + 2, c + j + 1])); }
  return m;
}
// rounded box (superquadric-free: box with bevelled, smooth-shaded edges)
export function rbox(sz, c, r = 0.01, seg = 3) {
  const h = sz.map((v) => v / 2), rr = Math.min(r, ...h), m = mesh(), g = [];
  for (let i = 0; i <= seg; i++) g.push([-1, (i / seg) * 0.5]); // param: corner arc from -45deg..0
  const line = (H) => { const a = []; for (let i = 0; i <= seg; i++) a.push([-H + rr, -Math.PI / 4 + (Math.PI / 4) * (i / seg)]); for (let i = 0; i <= seg; i++) a.push([H - rr, (Math.PI / 4) * (i / seg)]); return a; };
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, A = line(h[u]), B = line(h[v]), base = m.P.length;
    for (const [pu, au] of A) for (const [pv, av] of B) { const n = [0, 0, 0]; n[ax] = s; n[u] = Math.tan(au); n[v] = Math.tan(av); const N = V.norm(n), p = [0, 0, 0]; p[ax] = s * (h[ax] - rr) + N[ax] * rr; p[u] = pu + N[u] * rr; p[v] = pv + N[v] * rr; vert(m, V.add(c, p), N, [pu / sz[u] + 0.5, pv / sz[v] + 0.5]); }
    const nb = B.length; for (let i = 0; i < A.length - 1; i++) for (let j = 0; j < nb - 1; j++) { const a = base + i * nb + j, b = a + nb; if (s > 0) m.I.push(a, b, b + 1, a, b + 1, a + 1); else m.I.push(a, b + 1, b, a, a + 1, b + 1); }
  }
  return m;
}
export const boxSdf = (x, y, cx, cy, hx, hy, r = 0.03) => { const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };
// closed smooth outline through pts -> signed distance function (negative inside)
export function outline(pts, div = 14) {
  const n = pts.length, Q = [], g = (i) => pts[((i % n) + n) % n];
  for (let i = 0; i < n; i++) for (let k = 0; k < div; k++) { const t = k / div, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); Q.push([0, 1].map((j) => b[j] + 0.5 * t * (c[j] - a[j] + t * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j] + t * (3 * (b[j] - c[j]) + d[j] - a[j]))))); }
  const f = (x, y) => { let d = 1e9, w = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) { const [ax, ay] = Q[j], [bx, by] = Q[i], ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1); d = Math.min(d, Math.hypot(x - ax - t * ex, y - ay - t * ey)); if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) w = !w; } return w ? -d : d; };
  f.pts = Q; return f;
}
