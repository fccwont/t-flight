// Geometry helpers for the procedural C172: parametric surfaces, airfoil lofts, tubes, mirroring, merging.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DEG = Math.PI / 180;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Monotone cubic (Fritsch–Carlson) interpolation over sorted knots xs with values ys.
export function monotoneSpline(xs, ys) {
  const n = xs.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// Parametric grid surface. fn(u, v, outVec3). Smooth normals from central differences (seamless on closed v).
export function paramSurface(nu, nv, fn, { uv = null, closedV = false, flip = false } = {}) {
  const N = (nu + 1) * (nv + 1);
  const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), uvs = new Float32Array(N * 2);
  const p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), du = new THREE.Vector3(), dv = new THREE.Vector3(), n = new THREE.Vector3();
  const e = 1e-4;
  const wrapV = (v) => (closedV ? ((v % 1) + 1) % 1 : clamp(v, 0, 1));
  const normalAt = (u, v, eu) => {
    fn(clamp(u + eu, 0, 1), v, a); fn(clamp(u - eu, 0, 1), v, b); du.subVectors(a, b);
    fn(u, wrapV(v + e), a); fn(u, wrapV(v - e), b); dv.subVectors(a, b);
    return n.crossVectors(du, dv);
  };
  let k = 0;
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    for (let j = 0; j <= nv; j++, k++) {
      const v = j / nv;
      fn(u, v, p);
      pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z;
      normalAt(u, v, e);
      if (n.lengthSq() < 1e-14) normalAt(u < 0.5 ? u + 3e-3 : u - 3e-3, v, e);
      if (n.lengthSq() < 1e-14) n.set(0, u < 0.5 ? 0 : 0, u < 0.5 ? -1 : 1);
      n.normalize();
      if (flip) n.negate();
      nor[k * 3] = n.x; nor[k * 3 + 1] = n.y; nor[k * 3 + 2] = n.z;
      if (uv) { const t = uv(u, v, p); uvs[k * 2] = t[0]; uvs[k * 2 + 1] = t[1]; } else { uvs[k * 2] = u; uvs[k * 2 + 1] = v; }
    }
  }
  const idx = [];
  const R = nv + 1;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const A = i * R + j, B = A + R, C = A + 1, D = B + 1;
      if (flip) idx.push(A, D, B, A, C, D);
      else idx.push(A, B, D, A, D, C);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

// NACA 4-digit section as a closed loop: upper TE → LE → lower TE. Returns [{x, y, sharp}] (chord 0..1).
export function nacaSection(m, p, t, n, { x0 = 0, x1 = 1, nose = false } = {}) {
  const yt = (x) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const yc = (x) => (m === 0 ? 0 : x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / (1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x));
  const pts = [];
  const up = [], lo = [];
  for (let i = 0; i <= n; i++) {
    const b = (i / n) * Math.PI;
    const xf = (1 - Math.cos(b)) / 2; // cosine spacing 0..1
    const x = x0 + (x1 - x0) * xf;
    up.push({ x, y: yc(x) + yt(x) });
    lo.push({ x, y: yc(x) - yt(x) });
  }
  if (x0 > 0 && nose) {
    // control surface: rounded nose at x0 (semicircle between lower and upper)
    const yu = up[0].y, yl = lo[0].y, r = (yu - yl) / 2, cy = (yu + yl) / 2;
    for (let i = n; i >= 1; i--) pts.push({ x: up[i].x, y: up[i].y, sharp: i === n });
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI / 2 + (i / 8) * Math.PI;
      pts.push({ x: x0 + Math.cos(a) * r * 0.9, y: cy + Math.sin(a) * r });
    }
    for (let i = 1; i <= n; i++) pts.push({ x: lo[i].x, y: lo[i].y, sharp: i === n });
    return pts;
  }
  for (let i = n; i >= 0; i--) pts.push({ x: up[i].x, y: up[i].y, sharp: i === n && x1 >= 0.999 });
  for (let i = 1; i <= n; i++) pts.push({ x: lo[i].x, y: lo[i].y, sharp: i === n && x1 >= 0.999 });
  if (x1 < 0.999) {
    // cut section: vertical closing face (spar / hinge) with sharp corners
    pts[0].sharp = true;
    pts[pts.length - 1].sharp = true;
    const last = pts[pts.length - 1], first = pts[0];
    for (let i = 1; i < 4; i++) pts.push({ x: last.x, y: lerp(last.y, first.y, i / 4) });
    pts.push({ x: first.x, y: first.y, sharp: true });
  }
  return pts;
}

// Loft a 2D section through stations. station: { o: Vector3 (section origin), c: Vector3 (chord vector), t: Vector3 (thickness vector) }.
// Point = o + c*x + t*y. outward hint: + t direction is "upper".
export function loftSections(stations, sectionArg, { capStart = false, capEnd = false, uv = null } = {}) {
  const secAt = typeof sectionArg === 'function' ? sectionArg : () => sectionArg;
  let section = secAt(0);
  const sidx = [];
  const dupFlag = [];
  section.forEach((p, k) => {
    sidx.push(k); dupFlag.push(false);
    if ((p.sharp || p.seam) && k > 0 && k < section.length - 1) { sidx.push(k); dupFlag.push(true); }
  });
  const K = sidx.length;
  const pos = [], uvs = [], idx = [];
  const tmp = new THREE.Vector3();
  stations.forEach((s, si) => {
    const sec = secAt(si);
    for (let kk = 0; kk < K; kk++) {
      const p = sec[sidx[kk]];
      tmp.copy(s.o).addScaledVector(s.c, p.x).addScaledVector(s.t, p.y);
      pos.push(tmp.x, tmp.y, tmp.z);
      const t = uv ? uv(si, p, tmp, s, dupFlag[kk]) : [si / (stations.length - 1), kk / (K - 1)];
      uvs.push(t[0], t[1]);
    }
  });
  for (let si = 0; si < stations.length - 1; si++) {
    for (let kk = 0; kk < K - 1; kk++) {
      if (sidx[kk] === sidx[kk + 1]) continue; // zero-width split
      const A = si * K + kk, B = A + K, C = A + 1, D = B + 1;
      idx.push(A, B, D, A, D, C);
    }
  }
  const addCap = (si, flipIt) => {
    const s = stations[si];
    section = secAt(si);
    const base = pos.length / 3;
    // centroid
    let cx = 0, cy = 0;
    section.forEach((p) => { cx += p.x; cy += p.y; });
    cx /= section.length; cy /= section.length;
    tmp.copy(s.o).addScaledVector(s.c, cx).addScaledVector(s.t, cy);
    pos.push(tmp.x, tmp.y, tmp.z);
    uvs.push(...(uv ? uv(si, { x: cx, y: cy }, tmp, s) : [0, 0]));
    section.forEach((p) => {
      tmp.copy(s.o).addScaledVector(s.c, p.x).addScaledVector(s.t, p.y);
      pos.push(tmp.x, tmp.y, tmp.z);
      uvs.push(...(uv ? uv(si, p, tmp, s) : [0, 0]));
    });
    for (let k = 0; k < section.length - 1; k++) {
      if (flipIt) idx.push(base, base + 2 + k, base + 1 + k);
      else idx.push(base, base + 1 + k, base + 2 + k);
    }
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // auto-orient: the top-most section point should have a normal along +t
  section = secAt(Math.floor(stations.length / 2));
  let top = 0;
  section.forEach((p, k) => { if (p.y > section[top].y) top = k; });
  const kTop = sidx.indexOf(top);
  const mid = Math.floor(stations.length / 2) * K + kTop;
  const nrm = g.attributes.normal;
  const nTop = new THREE.Vector3(nrm.getX(mid), nrm.getY(mid), nrm.getZ(mid));
  const flipped = nTop.dot(stations[Math.floor(stations.length / 2)].t) < 0;
  if (flipped) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }
  // caps (flat shaded, appended after normal computation using separate geometry)
  const geos = [];
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  body.setIndex(idx);
  body.computeVertexNormals();
  // UV-only seams: average normals of duplicated 'seam' vertices
  {
    const nb = body.attributes.normal;
    for (let kk = 1; kk < K; kk++) {
      if (!dupFlag[kk] || !section[sidx[kk]].seam) continue;
      for (let si = 0; si < stations.length; si++) {
        const a = si * K + kk - 1, b = si * K + kk;
        const x = nb.getX(a) + nb.getX(b), y = nb.getY(a) + nb.getY(b), z = nb.getZ(a) + nb.getZ(b), l = Math.hypot(x, y, z) || 1;
        nb.setXYZ(a, x / l, y / l, z / l); nb.setXYZ(b, x / l, y / l, z / l);
      }
    }
  }
  geos.push(body);
  const spanDir = new THREE.Vector3().subVectors(stations[stations.length - 1].o, stations[0].o);
  for (const [want, si] of [[capStart, 0], [capEnd, stations.length - 1]]) {
    if (!want) continue;
    pos.length = 0; uvs.length = 0; idx.length = 0;
    addCap(si, false);
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    cg.setIndex(idx.slice());
    cg.computeVertexNormals();
    const n0 = new THREE.Vector3(cg.attributes.normal.getX(0), cg.attributes.normal.getY(0), cg.attributes.normal.getZ(0));
    const outward = si === 0 ? -1 : 1;
    if (n0.dot(spanDir) * outward < 0) {
      const ii = cg.index.array;
      for (let i = 0; i < ii.length; i += 3) { const t = ii[i + 1]; ii[i + 1] = ii[i + 2]; ii[i + 2] = t; }
      cg.computeVertexNormals();
    }
    geos.push(cg);
  }
  return geos.length === 1 ? body : mergeGeometries(geos);
}

// Mirror a geometry across the YZ plane (x → −x) with correct winding.
export function mirrorX(geo) {
  const g = geo.clone();
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    p.setX(i, -p.getX(i));
    if (n) n.setX(i, -n.getX(i));
  }
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
  }
  return g;
}

// Ensure geometry has position/normal/uv only (for merging), indexed.
export function clean(geo) {
  let g = geo.index ? geo : geo; // keep
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.index) {
    const n = g.attributes.position.count, a = new Uint32Array(n);
    for (let i = 0; i < n; i++) a[i] = i;
    g.setIndex(new THREE.BufferAttribute(a, 1));
  }
  return g;
}

export function merge(list) {
  const gs = list.filter(Boolean).map((g) => clean(g));
  if (!gs.length) return new THREE.BufferGeometry();
  return mergeGeometries(gs, false);
}

// Transform helper: returns geometry transformed by position / euler / scale.
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function xf(geo, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1], order = 'XYZ') {
  _e.set(rx, ry, rz, order);
  _q.setFromEuler(_e);
  _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
  return geo.applyMatrix4(_m);
}

// Orient a Y-axis geometry (e.g. CylinderGeometry) between two points.
const _up = new THREE.Vector3(0, 1, 0);
export function between(geo, a, b) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const d = new THREE.Vector3().subVectors(B, A), L = d.length();
  geo.scale(1, L, 1);
  geo.translate(0, 0, 0);
  _q.setFromUnitVectors(_up, d.normalize());
  _m.compose(A.add(B).multiplyScalar(0.5), _q, _s.set(1, 1, 1));
  return geo.applyMatrix4(_m);
}

// Cylinder from a to b with radius r (unit-height cylinder scaled).
export function rod(a, b, r, seg = 10, r2 = r) {
  return between(new THREE.CylinderGeometry(r2, r, 1, seg, 1), a, b);
}

// Tube through points
export function tube(points, r, seg = 24, radial = 8, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'centripetal');
  return new THREE.TubeGeometry(curve, seg, r, radial, closed);
}

// Lathe around the Z axis (profile [[r, z], ...]); segments around.
export function latheZ(profile, seg = 24) {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  // Lathe revolves around Y with profile (x=r, y=z): rotate so Y → −Z? keep Y→Z mapping: (x, y, z) → (x, z', y)
  g.rotateX(Math.PI / 2); // y → z
  return g;
}

// Rounded rectangle path in a canvas context.
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 2D signed distance to a convex/concave polygon (negative inside). pts: [[x,y],...]
export function sdPolygon(px, py, pts) {
  let d = Infinity, inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j][0], ay = pts[j][1], bx = pts[i][0], by = pts[i][1];
    const ex = bx - ax, ey = by - ay, wx = px - ax, wy = py - ay;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    const dx = wx - ex * t, dy = wy - ey * t;
    d = Math.min(d, dx * dx + dy * dy);
    if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  d = Math.sqrt(d);
  return inside ? -d : d;
}
