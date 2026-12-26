// Cut moving control surfaces out of a single baked airframe mesh (models where the elevons / doors are only
// painted on, or merged into the skin). Works in the model's planform: a region is a convex polygon in (x, z)
// (x forward, z right), optionally limited to the upper or lower skin (face normal y). Triangles are clipped
// exactly against the polygon edges (Sutherland-Hodgman), all vertex attributes are interpolated, so the cut-out
// piece and the remaining skin fit together seamlessly when the surface is at 0 deg.
// Also: connected components (pieces modelled separately but merged into one mesh).
import * as THREE from 'three';

// non-indexed attribute arrays of a geometry
function arrays(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const order = ['position', 'normal', 'uv', 'tangent', 'uv1', 'uv2', 'color', 'skinIndex', 'skinWeight']; // position must come first (clipping reads [0]); skin attributes only interpolate cleanly inside one bone's region
  const names = order.filter((n) => g.attributes[n]);
  // (colours and weights packed as whole numbers, interleaved data: read their real values, build() writes plain floats)
  const plain = (A) => { if (!A.normalized && !A.isInterleavedBufferAttribute) return A.array; const s = A.itemSize, a = new Float32Array(A.count * s); for (let i = 0; i < A.count; i++) for (let c = 0; c < s; c++) a[i * s + c] = A.getComponent(i, c); return a; };
  return { names, data: names.map((n) => ({ n, a: plain(g.attributes[n]), s: g.attributes[n].itemSize })) };
}

function build(names, out) {
  const geo = new THREE.BufferGeometry();
  names.forEach((n, i) => geo.setAttribute(n, new THREE.Float32BufferAttribute(out[i], out.size[i])));
  return geo;
}

// polygon vertex = array of attribute tuples; clip against half-plane f(v) >= 0 (f linear in x, z)
function clipPoly(poly, f) {
  const res = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const fa = f(a[0]), fb = f(b[0]);
    if (fa >= 0) res.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      res.push(a.map((va, k) => va.map((x, j) => x + (b[k][j] - x) * t)));
    }
  }
  return res;
}

// half-planes of a convex polygon [[x, z], ...] (either winding): f(p) >= 0 inside
function halfPlanes(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length]; area += x0 * z1 - x1 * z0; }
  const s = area > 0 ? 1 : -1;
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length], ex = q[0] - p[0], ez = q[1] - p[1];
    return (pos) => s * (ex * (pos[2] - p[1]) - ez * (pos[0] - p[0]));
  });
}

/**
 * Split `geo` (model space) into pieces. regions: [{ name, poly: [[x,z]...], skin: 'top'|'bottom'|undefined, yMin, yMax }]
 * (the first region that claims a piece of a triangle gets it). Returns { rest: geometry, parts: { name: geometry } }.
 */
export function splitRegions(geo, regions) {
  const { names, data } = arrays(geo);
  const count = data[0].a.length / 3;
  const outs = {}, mk = () => { const o = names.map(() => []); o.size = data.map((d) => d.s); return o; };
  const rest = mk();
  for (const r of regions) { outs[r.name] = mk(); r.hp = halfPlanes(r.poly); }
  const emit = (o, poly) => { // fan-triangulate a convex polygon
    for (let i = 1; i + 1 < poly.length; i++) for (const v of [poly[0], poly[i], poly[i + 1]]) v.forEach((attr, k) => o[k].push(...attr));
  };
  const tmpN = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let t = 0; t < count; t += 3) {
    const tri = [0, 1, 2].map((v) => data.map((d) => Array.from(d.a.subarray((t + v) * d.s, (t + v + 1) * d.s))));
    // face normal (for the skin filter)
    e1.fromArray(tri[1][0]).sub(tmpN.fromArray(tri[0][0]));
    e2.fromArray(tri[2][0]).sub(tmpN.fromArray(tri[0][0]));
    const ny = e1.clone().cross(e2).normalize().y;
    const ty = (tri[0][0][1] + tri[1][0][1] + tri[2][0][1]) / 3;
    let pieces = [tri]; // pieces still unclaimed (convex polygons)
    for (const r of regions) {
      if (r.skin === 'top' && !(ny > 0.2)) continue;
      if (r.skin === 'bottom' && !(ny < -0.2)) continue;
      if (r.yMax !== undefined && ty > r.yMax) continue;
      if (r.yMin !== undefined && ty < r.yMin) continue;
      const next = [];
      for (const poly of pieces) {
        // inside = clip by all half-planes
        let ins = poly;
        for (const f of r.hp) { ins = clipPoly(ins, f); if (ins.length < 3) break; }
        if (ins.length >= 3) emit(outs[r.name], ins);
        // outside = union over i of (inside h0..h(i-1)) and (outside h_i)
        let acc = poly;
        for (const f of r.hp) {
          const out = clipPoly(acc, (p) => -f(p));
          if (out.length >= 3) next.push(out);
          acc = clipPoly(acc, f);
          if (acc.length < 3) break;
        }
      }
      pieces = next;
      if (!pieces.length) break;
    }
    for (const poly of pieces) emit(rest, poly);
  }
  const parts = {};
  for (const r of regions) parts[r.name] = build(names, outs[r.name]);
  return { rest: build(names, rest), parts };
}

// Connected components (vertices welded by position). Returns [{ tris: [triangle indices], box }], largest first.
export function components(geo, eps = 1e-3) {
  const g = geo.index ? geo : null;
  const pos = geo.attributes.position;
  const idx = g ? geo.index.array : null;
  const nTri = (idx ? idx.length : pos.count) / 3;
  const key = new Map(), rep = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) / eps)},${Math.round(pos.getY(i) / eps)},${Math.round(pos.getZ(i) / eps)}`;
    if (!key.has(k)) key.set(k, key.size);
    rep[i] = key.get(k);
  }
  const par = new Int32Array(key.size).map((_, i) => i);
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const vi = (t, j) => (idx ? idx[t * 3 + j] : t * 3 + j);
  for (let t = 0; t < nTri; t++) { const a = find(rep[vi(t, 0)]); par[find(rep[vi(t, 1)])] = a; par[find(rep[vi(t, 2)])] = a; }
  const m = new Map();
  for (let t = 0; t < nTri; t++) { const r = find(rep[vi(t, 0)]); if (!m.has(r)) m.set(r, []); m.get(r).push(t); }
  const v = new THREE.Vector3();
  return [...m.values()].map((tris) => {
    const box = new THREE.Box3();
    for (const t of tris) for (let j = 0; j < 3; j++) box.expandByPoint(v.fromBufferAttribute(pos, vi(t, j)));
    return { tris, box };
  }).sort((a, b) => b.tris.length - a.tris.length);
}

// sub-geometry of a set of triangles (non-indexed)
export function pickTris(geo, tris) {
  const { names, data } = arrays(geo);
  const out = names.map(() => []);
  const set = new Set(tris);
  const count = data[0].a.length / 3;
  for (let t = 0; t < count / 3; t++) {
    if (!set.has(t)) continue;
    for (let v = 0; v < 3; v++) data.forEach((d, k) => out[k].push(...d.a.subarray((t * 3 + v) * d.s, (t * 3 + v + 1) * d.s)));
  }
  out.size = data.map((d) => d.s);
  return build(names, out);
}
export function dropTris(geo, tris) {
  const set = new Set(tris), keep = [];
  const n = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  for (let t = 0; t < n; t++) if (!set.has(t)) keep.push(t);
  return pickTris(geo, keep);
}

// Group placed on a hinge line (model space p0 -> p1); `mesh` is re-parented so it rotates about the line.
// set(angle) rotates (+ = right-hand about p0->p1).
export function hinge(parent, mesh, p0, p1) {
  const g = new THREE.Group();
  const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
  g.position.copy(a);
  parent.add(g);
  mesh.position.sub(a);
  g.add(mesh);
  const axis = b.sub(a).normalize();
  return { group: g, axis, set: (ang) => g.quaternion.setFromAxisAngle(axis, ang) };
}
