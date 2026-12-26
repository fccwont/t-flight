// Corner normals of a simplified mesh, read from the source surface just inside each triangle. The simplifier may pull a
// corner of a flat panel over a bevel (the position hardly changes), and the bevel's tilted normal would then shade the
// whole flat triangle. Only corners that lean away from a face which is flat in the source are split; the others stay shared.
const LEAF = 6;
export function bvh(P, I) {
  const n = I.length / 3, O = new Uint32Array(n), C = new Float32Array(n * 3), box = [], kid = [];
  for (let t = 0; t < n; t++) { O[t] = t; for (let c = 0; c < 3; c++) C[t * 3 + c] = (P[I[t * 3] * 3 + c] + P[I[t * 3 + 1] * 3 + c] + P[I[t * 3 + 2] * 3 + c]) / 3; }
  const node = (a, b) => {
    const id = kid.length / 2; kid.push(0, 0); const B = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], D = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let k = a; k < b; k++) { const t = O[k]; for (let v = 0; v < 3; v++) for (let c = 0; c < 3; c++) { const x = P[I[t * 3 + v] * 3 + c]; if (x < B[c]) B[c] = x; if (x > B[c + 3]) B[c + 3] = x; } for (let c = 0; c < 3; c++) { const x = C[t * 3 + c]; if (x < D[c]) D[c] = x; if (x > D[c + 3]) D[c + 3] = x; } }
    box.push(...B);
    let ax = 0; for (let c = 1; c < 3; c++) if (D[c + 3] - D[c] > D[ax + 3] - D[ax]) ax = c;
    if (b - a <= LEAF || D[ax + 3] - D[ax] < 1e-9) { kid[id * 2] = -1 - a; kid[id * 2 + 1] = b; return id; }
    const mid = (D[ax] + D[ax + 3]) / 2; let i = a, j = b - 1;
    while (i <= j) { if (C[O[i] * 3 + ax] < mid) i++; else { const q = O[i]; O[i] = O[j]; O[j--] = q; } }
    if (i === a || i === b) i = (a + b) >> 1;
    const l = node(a, i), r = node(i, b); kid[id * 2] = l; kid[id * 2 + 1] = r; return id;
  };
  if (n) node(0, n);
  return { P, I, O, box: Float64Array.from(box), kid: Int32Array.from(kid) };
}
const stack = new Int32Array(256), out = new Float64Array(4);
// closest point on triangle t to p -> barycentrics in out[0..2], squared distance (Ericson, Real-Time Collision Detection)
function closest(P, a, b, c, x, y, z) {
  const ax = P[a], ay = P[a + 1], az = P[a + 2], abx = P[b] - ax, aby = P[b + 1] - ay, abz = P[b + 2] - az, acx = P[c] - ax, acy = P[c + 1] - ay, acz = P[c + 2] - az;
  const apx = x - ax, apy = y - ay, apz = z - az, d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; let v = 0, w = 0;
  const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
  if (d1 <= 0 && d2 <= 0) { /* a */ } else if (d3 >= 0 && d4 <= d3) v = 1; else if (d6 >= 0 && d5 <= d6) w = 1; else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3 || 1); else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6 || 1);
  else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6) || 1); v = 1 - w; } else { const q = 1 / (va + vb + vc || 1e-30); v = vb * q; w = vc * q; }
  const dx = apx - abx * v - acx * w, dy = apy - aby * v - acy * w, dz = apz - abz * v - acz * w; out[0] = 1 - v - w; out[1] = v; out[2] = w; return dx * dx + dy * dy + dz * dz;
}
// { P, N, uv, idx } of the simplified mesh -> the same with split corners; stat counts them
export function sourceNormals(P, N, uv, src, idx, reach, stat = {}) {
  let T = null; const add = [], I = Uint32Array.from(idx), nv = P.length / 3, made = new Map(), cos = (d) => Math.cos(d * Math.PI / 180), lean = cos(9), flat = cos(5), wide = cos(14), same = cos(2);
  // source normal at the surface point nearest to x y z that faces like f; null when there is none within reach
  const at = (x, y, z, fx, fy, fz) => {
    T ||= bvh(P, src); let best = reach * reach, tri = -1, w0 = 0, w1 = 0, w2 = 0, sp = 0; stack[sp++] = 0;
    while (sp) {
      const n = stack[--sp], B = T.box, o = n * 6, dx = Math.max(B[o] - x, 0, x - B[o + 3]), dy = Math.max(B[o + 1] - y, 0, y - B[o + 4]), dz = Math.max(B[o + 2] - z, 0, z - B[o + 5]); if (dx * dx + dy * dy + dz * dz >= best) continue;
      const L = T.kid[n * 2], R = T.kid[n * 2 + 1]; if (L >= 0) { stack[sp++] = L; stack[sp++] = R; continue; }
      for (let q = -1 - L; q < R; q++) {
        const m = T.O[q] * 3, i0 = src[m] * 3, i1 = src[m + 1] * 3, i2 = src[m + 2] * 3; if ((N[i0] + N[i1] + N[i2]) * fx + (N[i0 + 1] + N[i1 + 1] + N[i2 + 1]) * fy + (N[i0 + 2] + N[i1 + 2] + N[i2 + 2]) * fz < 1.2) continue; // facing the same way
        const d = closest(P, i0, i1, i2, x, y, z); if (d < best) { best = d; tri = m; w0 = out[0]; w1 = out[1]; w2 = out[2]; }
      }
    }
    if (tri < 0) return null;
    const i0 = src[tri] * 3, i1 = src[tri + 1] * 3, i2 = src[tri + 2] * 3, r = [0, 1, 2].map((c) => N[i0 + c] * w0 + N[i1 + c] * w1 + N[i2 + c] * w2), l = Math.hypot(...r) || 1; return r.map((v) => v / l);
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx; const l = Math.hypot(fx, fy, fz); if (l < 1e-13) continue; fx /= l; fy /= l; fz /= l;
    const gx = (P[a] + P[b] + P[c]) / 3, gy = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, gz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    // (some source faces are wound against their normals: follow the normals)
    const sg = (N[a] + N[b] + N[c]) * fx + (N[a + 1] + N[b + 1] + N[c + 1]) * fy + (N[a + 2] + N[b + 2] + N[c + 2]) * fz < 0 ? -1 : 1; fx *= sg; fy *= sg; fz *= sg;
    const f = [fx, fy, fz]; let mid; // normal of the triangle's middle when the source is flat around it (undefined: not looked up yet)
    for (let k = 0; k < 3; k++) {
      const v = [a, b, c][k]; if (N[v] * fx + N[v + 1] * fy + N[v + 2] * fz > lean) continue;
      const ex = gx - P[v], ey = gy - P[v + 1], ez = gz - P[v + 2], el = Math.hypot(ex, ey, ez), on = (s) => at(P[v] + ex * s, P[v + 1] + ey * s, P[v + 2] + ez * s, fx, fy, fz);
      let q = on(Math.min(0.25, 0.0025 / (el || 1)));
      if (!q || dot(q, f) < flat) { // on a bevel or a curve: slivers along a bevel take the middle of the face, if it is flat there
        if (mid === undefined) { const m = at(gx, gy, gz, fx, fy, fz), h = m && on(0.6); mid = m && h && dot(m, h) > same && dot(m, f) > wide ? m : null; }
        if (!mid) continue; q = mid;
      }
      const key = v / 3 + '|' + Math.round(q[0] * 24) + '|' + Math.round(q[1] * 24) + '|' + Math.round(q[2] * 24); let id = made.get(key); if (id == null) { id = nv + add.length; made.set(key, id); add.push([v, ...q]); }
      I[t + k] = id; stat.fixed = (stat.fixed || 0) + 1;
    }
  }
  if (!add.length) return { P, N, uv, idx: I };
  const m = nv + add.length, P2 = new Float32Array(m * 3), N2 = new Float32Array(m * 3), U2 = new Float32Array(m * 2); P2.set(P); N2.set(N); U2.set(uv.subarray(0, nv * 2));
  add.forEach(([v, x, y, z], i) => { const o = (nv + i) * 3; P2[o] = P[v]; P2[o + 1] = P[v + 1]; P2[o + 2] = P[v + 2]; N2[o] = x; N2[o + 1] = y; N2[o + 2] = z; const u = v / 3 * 2; U2[(nv + i) * 2] = uv[u]; U2[(nv + i) * 2 + 1] = uv[u + 1]; });
  return { P: P2, N: N2, uv: U2, idx: I };
}
