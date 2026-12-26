// Helpers of pack_cap10.mjs: glb reading / writing (gltf-transform), a triangle BVH for surface queries,
// three.js geometry classes in Node (vendor/three). Everything works in the pit frame: X right, Y up, Z aft, metres.
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const V3 = pathToFileURL(path.join(ROOT, 'vendor/three/build/three.module.js')).href, JSM = pathToFileURL(path.join(ROOT, 'vendor/three/jsm/')).href;
export async function loadThree() {
  register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { if (s === 'three') return { url: ${JSON.stringify(V3)}, shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: ${JSON.stringify(JSM)} + s.slice(13), shortCircuit: true }; return n(s, c); }`));
  const THREE = await import('three'), { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js'), U = await import('three/addons/utils/BufferGeometryUtils.js');
  return { THREE, RoundedBoxGeometry, ...U };
}
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// ------------------------------------------------------------------------------------------------------------- BVH
export class BVH {
  constructor(tris) { // Float32Array of 9 floats a triangle
    const n = (this.n = tris.length / 9); this.TR = new Float32Array(tris);
    const O = (this.ORD = new Uint32Array(n)), cen = new Float32Array(n * 3), TR = this.TR, nb = [], ni = [];
    for (let i = 0; i < n; i++) { O[i] = i; for (let k = 0; k < 3; k++) cen[i * 3 + k] = (TR[i * 9 + k] + TR[i * 9 + 3 + k] + TR[i * 9 + 6 + k]) / 3; }
    const build = (s, e) => {
      const id = ni.length / 3; ni.push(0, 0, 0); nb.push(0, 0, 0, 0, 0, 0);
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9];
      for (let i = s; i < e; i++) { const t = O[i]; for (let v = 0; v < 9; v += 3) for (let k = 0; k < 3; k++) { const q = TR[t * 9 + v + k]; if (q < mn[k]) mn[k] = q; if (q > mx[k]) mx[k] = q; } for (let k = 0; k < 3; k++) { const q = cen[t * 3 + k]; if (q < a[k]) a[k] = q; if (q > b[k]) b[k] = q; } }
      for (let k = 0; k < 3; k++) { nb[id * 6 + k] = mn[k]; nb[id * 6 + 3 + k] = mx[k]; }
      if (e - s <= 4) { ni[id * 3] = s; ni[id * 3 + 1] = e - s; ni[id * 3 + 2] = 1; return id; }
      const d = [0, 1, 2].map((k) => b[k] - a[k]), ax = d.indexOf(Math.max(...d)), sp = (a[ax] + b[ax]) / 2; let i = s, j = e - 1;
      while (i <= j) if (cen[O[i] * 3 + ax] < sp) i++; else { const t = O[i]; O[i] = O[j]; O[j--] = t; }
      const m = i === s || i === e ? (s + e) >> 1 : i, l = build(s, m), r = build(m, e); ni[id * 3] = l; ni[id * 3 + 1] = r; return id;
    };
    build(0, n); this.NB = Float32Array.from(nb); this.NI = Int32Array.from(ni);
  }
}
const stack = new Int32Array(256);
// nearest hit: [t, triangle] or [tmax, -1]
export function cast({ TR, NB, NI, ORD }, ox, oy, oz, dx, dy, dz, tmax, eps = 1e-5) {
  const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12); let best = tmax, hit = -1, sp = 0; stack[sp++] = 0;
  while (sp) {
    const n = stack[--sp], o = n * 6;
    let a = (NB[o] - ox) * ix, b = (NB[o + 3] - ox) * ix, lo = Math.min(a, b), hi = Math.max(a, b);
    a = (NB[o + 1] - oy) * iy; b = (NB[o + 4] - oy) * iy; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
    a = (NB[o + 2] - oz) * iz; b = (NB[o + 5] - oz) * iz; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
    if (hi < Math.max(lo, 0) || lo > best) continue;
    if (!NI[n * 3 + 2]) { stack[sp++] = NI[n * 3]; stack[sp++] = NI[n * 3 + 1]; continue; }
    for (let i = NI[n * 3], e = i + NI[n * 3 + 1]; i < e; i++) {
      const q = ORD[i], t = q * 9, e1x = TR[t + 3] - TR[t], e1y = TR[t + 4] - TR[t + 1], e1z = TR[t + 5] - TR[t + 2], e2x = TR[t + 6] - TR[t], e2y = TR[t + 7] - TR[t + 1], e2z = TR[t + 8] - TR[t + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-14) continue;
      const id = 1 / det, sx = ox - TR[t], sy = oy - TR[t + 1], sz = oz - TR[t + 2], u = (sx * px + sy * py + sz * pz) * id; if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * id; if (v < 0 || u + v > 1) continue;
      const w = (e2x * qx + e2y * qy + e2z * qz) * id; if (w > eps && w < best) { best = w; hit = q; }
    }
  }
  return [best, hit];
}

export const meshNodes = (doc) => doc.getRoot().listNodes().filter((n) => n.getMesh());
// triangles of the nodes that pass the filter (node, material); node matrices are identity in these files
export function triangles(doc, keep) {
  const out = [];
  for (const n of meshNodes(doc)) for (const p of n.getMesh().listPrimitives()) {
    if (!keep(n, p.getMaterial())) continue; const a = p.getAttribute('POSITION').getArray(), ix = p.getIndices()?.getArray(), c = ix ? ix.length : a.length / 3;
    for (let i = 0; i < c; i++) { const j = (ix ? ix[i] : i) * 3; out.push(a[j], a[j + 1], a[j + 2]); }
  }
  return new Float32Array(out);
}

// triangles of the material `name` handed to clones of it by where they lie in the texture: pick(u, v) -> new material name (same picture)
export function splitMaterial(doc, name, pick) {
  const buf = doc.getRoot().listBuffers()[0], made = new Map(), count = {};
  for (const n of meshNodes(doc)) for (const p of n.getMesh().listPrimitives()) {
    const m = p.getMaterial(); if (!m || m.getName() !== name) continue; const uv = p.getAttribute('TEXCOORD_0').getArray(), ix = p.getIndices().getArray(), by = new Map();
    for (let t = 0; t < ix.length; t += 3) { const u = (uv[ix[t] * 2] + uv[ix[t + 1] * 2] + uv[ix[t + 2] * 2]) / 3, v = (uv[ix[t] * 2 + 1] + uv[ix[t + 1] * 2 + 1] + uv[ix[t + 2] * 2 + 1]) / 3, k = pick(u, v); (by.get(k) || by.set(k, []).get(k)).push(ix[t], ix[t + 1], ix[t + 2]); }
    let first = true; for (const [k, idx] of by) {
      count[k] = (count[k] || 0) + idx.length / 3; const key = k + (m.getDoubleSided() ? '|2' : ''); if (!made.has(key)) made.set(key, m.clone().setName(k)); const use = new Map(), order = [], J = idx.map((i) => { if (!use.has(i)) { use.set(i, order.length); order.push(i); } return use.get(i); }), q = first ? p : doc.createPrimitive();
      const src = p.listSemantics().map((s) => [s, p.getAttribute(s)]); if (first) p.__src = src; for (const [s, a] of p.__src || src) { const c = a.getElementSize(), A = a.getArray(), B = new A.constructor(order.length * c); order.forEach((i, j) => { for (let e = 0; e < c; e++) B[j * c + e] = A[i * c + e]; }); q.setAttribute(s, doc.createAccessor().setType(a.getType()).setArray(B).setNormalized(a.getNormalized()).setBuffer(buf)); }
      q.setIndices(doc.createAccessor().setType('SCALAR').setArray(order.length > 65535 ? new Uint32Array(J) : new Uint16Array(J)).setBuffer(buf)).setMaterial(made.get(key)); if (!first) n.getMesh().addPrimitive(q); first = false;
    }
  }
  return count;
}

// one smooth normal per point of a pane (corner-angle weights), so that blown glass does not mirror the sky in flat triangles
export function smoothNormals(doc, keep, crease = 0.5) {
  const buf = doc.getRoot().listBuffers()[0]; let count = 0;
  for (const n of meshNodes(doc)) for (const p of n.getMesh().listPrimitives()) {
    if (!keep(n, p.getMaterial())) continue; const a = p.getAttribute('POSITION').getArray(), c = a.length / 3, ix = p.getIndices() ? p.getIndices().getArray() : Uint32Array.from({ length: c }, (_, i) => i), at = new Map(), F = [];
    for (let t = 0; t < ix.length; t += 3) {
      const v = [0, 1, 2].map((k) => [0, 1, 2].map((j) => a[ix[t + k] * 3 + j])), d = (i, j) => v[j].map((x, q) => x - v[i][q]), e = d(0, 1), f = d(0, 2), g = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...g); if (l < 1e-12) { F.push(null); continue; }
      const N = g.map((x) => x / l), W = [0, 1, 2].map((k) => { const p1 = d(k, (k + 1) % 3), p2 = d(k, (k + 2) % 3); return Math.acos(Math.max(-1, Math.min(1, (p1[0] * p2[0] + p1[1] * p2[1] + p1[2] * p2[2]) / (Math.hypot(...p1) * Math.hypot(...p2) || 1)))); });
      F.push(N); for (let k = 0; k < 3; k++) { const key = v[k].map((x) => Math.round(x * 5000)).join(); (at.get(key) || at.set(key, []).get(key)).push([N, W[k]]); }
    }
    const P = [], U = [], C = [], I = [], uv = p.getAttribute('TEXCOORD_0')?.getArray(), col = p.getAttribute('COLOR_0'), ca = col?.getArray(), cn = col?.getElementSize(), Nn = [], made = new Map();
    for (let t = 0; t < ix.length; t += 3) { const N = F[t / 3]; if (!N) continue; for (let k = 0; k < 3; k++) {
      const i = ix[t + k], key = [0, 1, 2].map((j) => Math.round(a[i * 3 + j] * 5000)).join(), s = [0, 0, 0]; for (const [m, w] of at.get(key)) if (m[0] * N[0] + m[1] * N[1] + m[2] * N[2] > crease) for (let j = 0; j < 3; j++) s[j] += m[j] * w; const l = Math.hypot(...s) || 1, q = s.map((x) => x / l), id = i + '|' + q.map((x) => Math.round(x * 100)).join();
      if (!made.has(id)) { made.set(id, P.length / 3); P.push(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]); Nn.push(...q); if (uv) U.push(uv[i * 2], uv[i * 2 + 1]); if (ca) for (let j = 0; j < cn; j++) C.push(ca[i * cn + j]); } I.push(made.get(id)); } }
    const set = (s, type, arr, norm = false) => p.setAttribute(s, doc.createAccessor().setType(type).setArray(arr).setNormalized(norm).setBuffer(buf));
    set('POSITION', 'VEC3', new Float32Array(P)); set('NORMAL', 'VEC3', new Float32Array(Nn)); if (uv) set('TEXCOORD_0', 'VEC2', new Float32Array(U)); if (ca) set('COLOR_0', col.getType(), new ca.constructor(C), col.getNormalized());
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(I)).setBuffer(buf)); count += I.length / 3;
  }
  return count;
}

// Loop subdivision of the triangles of the nodes that pass the filter (welded by position, texture corners kept)
export function subdivide(doc, keep, times = 1) {
  const buf = doc.getRoot().listBuffers()[0]; let count = 0;
  for (const n of meshNodes(doc)) for (const p of n.getMesh().listPrimitives()) {
    if (!keep(n, p.getMaterial())) continue; const a = p.getAttribute('POSITION').getArray(), uv = p.getAttribute('TEXCOORD_0').getArray(), ix = p.getIndices().getArray(), col = p.getAttribute('COLOR_0'), c0 = col ? Array.from(col.getArray().slice(0, col.getElementSize())) : null;
    let P = [], F = [], U = []; const at = new Map(); for (let t = 0; t < ix.length; t += 3) { const f = [0, 1, 2].map((k) => { const i = ix[t + k], v = [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]], q = v.map((x) => Math.round(x * 20000)).join(); if (!at.has(q)) { at.set(q, P.length); P.push(v); } return at.get(q); }); if (f[0] === f[1] || f[1] === f[2] || f[2] === f[0]) continue; F.push(f); U.push([0, 1, 2].map((k) => [uv[ix[t + k] * 2], uv[ix[t + k] * 2 + 1]])); }
    for (let s = 0; s < times; s++) {
      const E = new Map(), nb = P.map(() => new Set()), rim = P.map(() => []), key = (i, j) => (i < j ? i * 1e6 + j : j * 1e6 + i);
      for (const f of F) for (let k = 0; k < 3; k++) { const i = f[k], j = f[(k + 1) % 3], q = key(i, j), e = E.get(q) || E.set(q, { i, j, o: [] }).get(q); e.o.push(f[(k + 2) % 3]); nb[i].add(j); nb[j].add(i); }
      const Q = []; for (const e of E.values()) { if (e.o.length !== 2) { rim[e.i].push(e.j); rim[e.j].push(e.i); } }
      P.forEach((v, i) => { if (rim[i].length) { const r = rim[i]; Q.push(r.length === 2 ? v.map((x, k) => 0.75 * x + 0.125 * (P[r[0]][k] + P[r[1]][k])) : v); return; } const N = [...nb[i]], m = N.length, b = m === 3 ? 3 / 16 : 3 / (8 * m); Q.push(v.map((x, k) => (1 - m * b) * x + b * N.reduce((q, j) => q + P[j][k], 0))); });
      for (const e of E.values()) { e.m = Q.length; Q.push(P[e.i].map((x, k) => (e.o.length === 2 ? 0.375 * (x + P[e.j][k]) + 0.125 * (P[e.o[0]][k] + P[e.o[1]][k]) : (x + P[e.j][k]) / 2))); }
      const G = [], W = []; F.forEach((f, t) => { const m = [0, 1, 2].map((k) => E.get(key(f[k], f[(k + 1) % 3])).m), u = U[t], h = [0, 1, 2].map((k) => [(u[k][0] + u[(k + 1) % 3][0]) / 2, (u[k][1] + u[(k + 1) % 3][1]) / 2]); G.push([f[0], m[0], m[2]], [m[0], f[1], m[1]], [m[2], m[1], f[2]], m); W.push([u[0], h[0], h[2]], [h[0], u[1], h[1]], [h[2], h[1], u[2]], h); });
      P = Q; F = G; U = W;
    }
    const N = P.map(() => [0, 0, 0]); for (const f of F) { const [v, w, x] = f.map((i) => P[i]), e = w.map((q, k) => q - v[k]), g = x.map((q, k) => q - v[k]), c = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]; for (const i of f) for (let k = 0; k < 3; k++) N[i][k] += c[k]; }
    const V = [], O = [], T = [], I = [], made = new Map(); F.forEach((f, t) => f.forEach((i, k) => { const u = U[t][k], q = i + '|' + u.map((x) => Math.round(x * 8192)).join(); if (!made.has(q)) { made.set(q, V.length / 3); const l = Math.hypot(...N[i]) || 1; V.push(...P[i]); O.push(...N[i].map((x) => x / l)); T.push(...u); } I.push(made.get(q)); }));
    const set = (s, type, arr, norm = false) => p.setAttribute(s, doc.createAccessor().setType(type).setArray(arr).setNormalized(norm).setBuffer(buf)); set('POSITION', 'VEC3', new Float32Array(V)); set('NORMAL', 'VEC3', new Float32Array(O)); set('TEXCOORD_0', 'VEC2', new Float32Array(T)); if (c0) set('COLOR_0', col.getType(), new (col.getArray().constructor)(Array.from({ length: (V.length / 3) * c0.length }, (_, i) => c0[i % c0.length])), col.getNormalized());
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(I)).setBuffer(buf)); count += F.length;
  }
  return count;
}

// the flat faces towards +z at the heights `planes` meshed again: the source fills the sheet between the holes with slivers half a
// metre long, along which light stored per vertex draws streaks. Same outline, same picture, even triangles (Delaunay flips
// between halvings of the long edges). Faces whose picture is laid on differently keep their triangles.
export function remesh(doc, keep, planes, edge) {
  const buf = doc.getRoot().listBuffers()[0], out = [0, 0];
  for (const n of meshNodes(doc)) for (const p of n.getMesh().listPrimitives()) {
    if (!keep(n, p.getMaterial())) continue;
    const A = Object.fromEntries(p.listSemantics().map((q) => { const x = p.getAttribute(q); return [q, { x, w: x.getElementSize(), v: Array.from(x.getArray()) }]; })), P = A.POSITION.v, U = A.TEXCOORD_0.v, ix = Array.from(p.getIndices().getArray()), F = [];
    let rest = ix; const N0 = P.length / 3;
    for (const z of planes) {
      const mine = [], other = []; for (let t = 0; t < rest.length; t += 3) { const [i, j, k] = rest.slice(t, t + 3), up = (P[j * 3] - P[i * 3]) * (P[k * 3 + 1] - P[i * 3 + 1]) - (P[j * 3 + 1] - P[i * 3 + 1]) * (P[k * 3] - P[i * 3]); ([i, j, k].every((q) => Math.abs(P[q * 3 + 2] - z) < 2e-4) && up > 1e-12 ? mine : other).push(i, j, k); }
      // picture coordinates as a plane over x, y: the mapping most of the area agrees on
      const fit = (l) => { const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], R = [[0, 0, 0], [0, 0, 0]]; for (const i of l) { const q = [1, P[i * 3], P[i * 3 + 1]]; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) M[r][c] += q[r] * q[c]; for (let c = 0; c < 2; c++) R[c][r] += q[r] * U[i * 2 + c]; } } return R.map((b) => { const m = M.map((r, i) => [...r, b[i]]); for (let i = 0; i < 3; i++) { let k = i; for (let r = i; r < 3; r++) if (Math.abs(m[r][i]) > Math.abs(m[k][i])) k = r; [m[i], m[k]] = [m[k], m[i]]; for (let r = 0; r < 3; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c < 4; c++) m[r][c] -= f * m[i][c]; } } return m.map((r, i) => r[3] / r[i]); }); };
      let good = mine, K = null; const bad = []; for (let g = 0; g < 6; g++) { K = fit(good); const err = (i) => Math.max(...K.map((c, k) => Math.abs(c[0] + c[1] * P[i * 3] + c[2] * P[i * 3 + 1] - U[i * 2 + k]))), G = []; let worst = 0; for (let t = 0; t < good.length; t += 3) worst = Math.max(worst, ...good.slice(t, t + 3).map(err)); if (worst < 0.002) break; for (let t = 0; t < good.length; t += 3) { const f = good.slice(t, t + 3); (Math.max(...f.map(err)) > worst * 0.5 ? bad : G).push(...f); } good = G; }
      if (!good.length) { rest = [...other, ...bad]; continue; }
      // points in the plane, welded
      const V = [], at = new Map(), T = [], id = (i) => { const k = Math.round(P[i * 3] * 5e4) + '_' + Math.round(P[i * 3 + 1] * 5e4); if (!at.has(k)) { at.set(k, V.length); V.push([P[i * 3], P[i * 3 + 1]]); } return at.get(k); }; for (let t = 0; t < good.length; t += 3) { const f = good.slice(t, t + 3).map(id); if (f[0] !== f[1] && f[1] !== f[2] && f[2] !== f[0]) T.push(f); }
      const area = (i, j, k) => (V[j][0] - V[i][0]) * (V[k][1] - V[i][1]) - (V[j][1] - V[i][1]) * (V[k][0] - V[i][0]), len = (i, j) => Math.hypot(V[i][0] - V[j][0], V[i][1] - V[j][1]), key = (i, j) => (i < j ? i + '_' + j : j + '_' + i);
      const edges = () => { const E = new Map(); T.forEach((f, t) => { for (let k = 0; k < 3; k++) { const q = key(f[k], f[(k + 1) % 3]); (E.get(q) || E.set(q, []).get(q)).push(t); } }); return E; };
      const cot = (a, i, j) => { const x = [V[i][0] - V[a][0], V[i][1] - V[a][1]], y = [V[j][0] - V[a][0], V[j][1] - V[a][1]]; return (x[0] * y[0] + x[1] * y[1]) / Math.max(1e-14, Math.abs(x[0] * y[1] - x[1] * y[0])); };
      const flip = () => { for (let g = 0; g < 60; g++) { const E = edges(), used = new Set(); let c = 0; for (const [q, l] of E) { if (l.length !== 2 || used.has(l[0]) || used.has(l[1])) continue; const [i, j] = q.split('_').map(Number), a = T[l[0]].find((x) => x !== i && x !== j), b = T[l[1]].find((x) => x !== i && x !== j); if (a === b || cot(a, i, j) + cot(b, i, j) > -1e-6 || E.has(key(a, b))) continue; const f1 = area(a, i, b) > 0 ? [a, i, b] : [a, b, i], f2 = area(a, b, j) > 0 ? [a, b, j] : [a, j, b], s0 = Math.abs(area(...T[l[0]])) + Math.abs(area(...T[l[1]])), s1 = Math.abs(area(...f1)) + Math.abs(area(...f2)); if (Math.abs(s0 - s1) > 1e-10 || Math.min(Math.abs(area(...f1)), Math.abs(area(...f2))) < 1e-10) continue; T[l[0]] = f1; T[l[1]] = f2; used.add(l[0]); used.add(l[1]); c++; } if (!c) break; } };
      flip(); const lim = (l) => (l.length === 2 ? edge : edge * 1.5);
      for (let g = 0; g < 40 && T.length < 20000; g++) {
        const E = edges(); let most = 0; for (const [q, l] of E) { const [i, j] = q.split('_').map(Number), d = len(i, j); if (d > lim(l)) most = Math.max(most, d); } if (!most) break;
        // the longest edges first, one of a triangle at a time, so that the halves come out compact
        const list = [...E].map(([q, l]) => { const [i, j] = q.split('_').map(Number); return { i, j, l, d: len(i, j) }; }).filter((e) => e.d > Math.max(lim(e.l), most * 0.6)).sort((x, y) => y.d - x.d), used = new Set();
        for (const e of list) { if (e.l.some((t) => used.has(t))) continue; e.l.forEach((t) => used.add(t)); const m = V.length; V.push([(V[e.i][0] + V[e.j][0]) / 2, (V[e.i][1] + V[e.j][1]) / 2]); for (const t of e.l) { const f = T[t], k = f.findIndex((x, q) => (x === e.i && f[(q + 1) % 3] === e.j) || (x === e.j && f[(q + 1) % 3] === e.i)), [a, b, c] = [f[k], f[(k + 1) % 3], f[(k + 2) % 3]]; T[t] = [a, m, c]; T.push([m, b, c]); } }
        flip();
      }
      const base = P.length / 3, C = A.COLOR_0, c0 = C ? C.v.slice(good[0] * C.w, good[0] * C.w + C.w) : null, nz = A.NORMAL.v.slice(good[0] * 3, good[0] * 3 + 3).map((x) => Math.round(x)); for (const [x, y] of V) { P.push(x, y, z); A.NORMAL.v.push(...nz); U.push(K[0][0] + K[0][1] * x + K[0][2] * y, K[1][0] + K[1][1] * x + K[1][2] * y); if (C) C.v.push(...c0); for (const q in A) if (!/^(POSITION|NORMAL|TEXCOORD_0|COLOR_0)$/.test(q)) throw Error('attribute ' + q); }
      for (const f of T) F.push(...(area(...f) > 0 ? f : [f[0], f[2], f[1]]).map((i) => i + base)); out[0] += good.length / 3; out[1] += T.length; rest = [...other, ...bad]; console.log('remesh z', z, 'triangles', good.length / 3, '->', T.length, 'left alone', bad.length / 3);
    }
    // points no longer used go
    const I = [...rest, ...F], use = new Map(); for (const i of I) if (!use.has(i)) use.set(i, use.size); const order = [...use.keys()];
    for (const q in A) { const { x, w, v } = A[q], B = new (x.getArray().constructor)(order.length * w); order.forEach((i, j) => { for (let k = 0; k < w; k++) B[j * w + k] = v[i * w + k]; }); p.setAttribute(q, doc.createAccessor().setType(x.getType()).setArray(B).setNormalized(x.getNormalized()).setBuffer(buf)); }
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(I.map((i) => use.get(i)))).setBuffer(buf));
  }
  return out;
}

// evens out the grain of the light bake on flat parts: mean over the points of the same face within about `r`
export function evenLight(doc, keep, r) {
  let count = 0; const cell = r * 2, R2 = cell * cell;
  for (const n of meshNodes(doc)) {
    const V = []; for (const p of n.getMesh().listPrimitives()) { if (!keep(n, p.getMaterial())) continue; const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), L = p.getAttribute('_LIT'); if (!L) continue; const e = [], q = []; for (let i = 0; i < P.getCount(); i++) V.push({ p: P.getElement(i, e).slice(), n: N.getElement(i, q).slice(), l: L.getElement(i, []).slice(), L, i }); }
    const G = new Map(), key = (x, y, z) => x + '_' + y + '_' + z, at = (v) => v.p.map((x) => Math.floor(x / cell)); for (const v of V) { const k = key(...at(v)); (G.get(k) || G.set(k, []).get(k)).push(v); }
    for (const v of V) {
      const [x, y, z] = at(v), s = [0, 0, 0, 0]; let w = 0;
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const q of G.get(key(x + a, y + b, z + c)) || []) {
        const d = q.p.map((t, k) => t - v.p[k]), d2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]; if (d2 > R2 || q.n[0] * v.n[0] + q.n[1] * v.n[1] + q.n[2] * v.n[2] < 0.94 || Math.abs(d[0] * v.n[0] + d[1] * v.n[1] + d[2] * v.n[2]) > 0.003) continue;
        const g = Math.exp((-2 * d2) / (r * r)); w += g; for (let k = 0; k < 4; k++) s[k] += g * q.l[k] * q.l[k];
      }
      v.o = s.map((t) => Math.sqrt(t / w)); count++;
    }
    for (const v of V) v.L.setElement(v.i, v.o);
  }
  return count;
}

// normals as int8: smaller file
export function packNormals(doc) {
  const buf = doc.getRoot().listBuffers()[0]; doc.createExtension(KHRMeshQuantization).setRequired(true);
  for (const n of meshNodes(doc)) for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('NORMAL'); if (!a || a.getNormalized()) continue; p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(Int8Array.from(a.getArray(), (x) => Math.max(-127, Math.min(127, Math.round(x * 127))))).setNormalized(true).setBuffer(buf)); }
  for (const a of doc.getRoot().listAccessors()) if (!a.listParents().some((p) => p !== doc.getRoot())) a.dispose();
}
