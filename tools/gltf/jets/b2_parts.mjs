// Real parts of other cockpits for the flight deck of the B-2 (b2.mjs), put into the body frame (x right, y up, z aft, metres):
//   c17(..)  levers, knobs and boxes of the C-17 cockpit by Delta Simulations (CC BY-NC 4.0): shape and paint colours
//   f15(..)  console panels of the FlightGear F-15 (GPL-2.0-or-later): shape, picture, switches and knobs with their movement
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { Src } from '../pack_a380x_src.mjs';

const hyp = Math.hypot, norm = (n) => { const l = hyp(...n) || 1; return n.map((x) => x / l); };
// { P, N, U?, C?, I } with fewer triangles (error in metres)
export async function simplify(g, tol, tris = 0, locks = null) {
  await MeshoptSimplifier.ready; const nv = g.P.length / 3, W = g.U ? 5 : 3, A = new Float32Array(nv * W); for (let i = 0; i < nv; i++) { A.set([g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2]], i * W); if (g.U) A.set([g.U[i * 2], g.U[i * 2 + 1]], i * W + 3); }
  const F = new Float32Array(g.P), [K] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(g.I), F, 3, A, W, g.U ? [0.002, 0.002, 0.002, 0.08, 0.08] : [0.002, 0.002, 0.002], locks, tris * 3, tol, ['ErrorAbsolute', 'Prune']);
  const map = new Map(), o = { P: [], N: [], I: [], ...(g.U ? { U: [] } : {}), ...(g.C ? { C: [] } : {}) }; for (const i of K) { let j = map.get(i); if (j === undefined) { j = map.size; map.set(i, j); o.P.push(g.P[i * 3], g.P[i * 3 + 1], g.P[i * 3 + 2]); o.N.push(g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2]); if (g.U) o.U.push(g.U[i * 2], g.U[i * 2 + 1]); if (g.C) o.C.push(g.C[i * 3], g.C[i * 3 + 1], g.C[i * 3 + 2]); } o.I.push(j); } return o;
}
// the same points used once: normals of a hard edge stay apart
export function weldUp(g) { const map = new Map(), re = []; const o = { P: [], N: [], I: [], ...(g.U ? { U: [] } : {}), ...(g.C ? { C: [] } : {}) }; for (let i = 0; i < g.P.length / 3; i++) { const k = [g.P[i * 3], g.P[i * 3 + 1], g.P[i * 3 + 2]].map((x) => Math.round(x * 1e5)).join() + '|' + [g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2]].map((x) => Math.round(x * 24)).join() + (g.U ? '|' + [g.U[i * 2], g.U[i * 2 + 1]].map((x) => Math.round(x * 8192)).join() : '') + (g.C ? '|' + [g.C[i * 3], g.C[i * 3 + 1], g.C[i * 3 + 2]].map((x) => Math.round(x * 500)).join() : ''); let j = map.get(k); if (j === undefined) { j = map.size; map.set(k, j); o.P.push(g.P[i * 3], g.P[i * 3 + 1], g.P[i * 3 + 2]); o.N.push(g.N[i * 3], g.N[i * 3 + 1], g.N[i * 3 + 2]); if (g.U) o.U.push(g.U[i * 2], g.U[i * 2 + 1]); if (g.C) o.C.push(g.C[i * 3], g.C[i * 3 + 1], g.C[i * 3 + 2]); } re.push(j); } for (const i of g.I) o.I.push(re[i]); return o; }

let S17 = null;
// nodes: test(index, name, path) -> bool; paint: [[/material/, [r, g, b] linear] ..]; fit(p) / turn(n): C-17 frame (x left, y up, z forward) -> body
export async function c17({ nodes, paint = [], fit, turn = (n) => [-n[0], n[1], -n[2]], tol = 0.0004, tris = 0, keep = null }) {
  S17 ||= new Src('_dbg/c17d/model/C17int.gltf'); const S = S17, g = S.g, o = { P: [], N: [], C: [], I: [] }, path = (i) => { const L = []; for (let p = S.parent[i]; p >= 0; p = S.parent[p]) L.unshift(g.nodes[p].name); return L.join('/'); };
  g.nodes.forEach((n, i) => {
    if (n.mesh === undefined || !nodes(i, n.name || '', path(i))) return; const W = S.world(i); for (const q of g.meshes[n.mesh].primitives) {
      const m = g.materials[q.material], c = (paint.find(([re]) => re.test(m?.name || '')) || [null, (m?.pbrMetallicRoughness?.baseColorFactor || [0.05, 0.05, 0.05]).slice(0, 3)])[1]; if (!c) continue;
      const P = S.acc(q.attributes.POSITION), N = S.acc(q.attributes.NORMAL), X = q.indices !== undefined ? S.acc(q.indices) : Float64Array.from({ length: P.length / 3 }, (_, k) => k), o0 = o.P.length / 3, det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]), raw = [];
      for (let k = 0; k < P.length / 3; k++) { const p = [0, 1, 2].map((r) => W[r] * P[k * 3] + W[4 + r] * P[k * 3 + 1] + W[8 + r] * P[k * 3 + 2] + W[12 + r]), nn = norm([0, 1, 2].map((r) => W[r] * N[k * 3] + W[4 + r] * N[k * 3 + 1] + W[8 + r] * N[k * 3 + 2])); raw.push(p); o.P.push(...fit(p)); o.N.push(...turn(nn)); o.C.push(...c); }
      for (let k = 0; k < X.length; k += 3) { const t = [X[k], X[k + 1], X[k + 2]]; if (keep && !keep(t.map((j) => raw[j]))) continue; if (det < 0) t.reverse(); o.I.push(...t.map((j) => j + o0)); }
    }
  });
  if (!o.I.length) throw new Error('c17: nothing found'); const w = weldUp(o), r = tol ? await simplify(w, tol, tris) : w; r.was = o.I.length / 3; return r;
}

let D15 = null;
export async function f15doc() { return (D15 ||= await new NodeIO().registerExtensions(ALL_EXTENSIONS).read('_dbg/jets/work/f15_pit0.glb')); }
// parts whose middle lies in the box [x0, x1, y0, y1, z0, z1] (F-15 cockpit frame), moved by at: [{ key, obj, P, N, U, I, C, mat, fg }]
export async function f15({ box: B, at = [0, 0, 0], skip = null, turn180 = false, only = null, screws = false }) {
  const D = await f15doc(), out = [], v = [], cx = (B[0] + B[1]) / 2, cz = (B[4] + B[5]) / 2, T = (p) => (turn180 ? [2 * cx - p[0] + at[0], p[1] + at[1], 2 * cz - p[2] + at[2]] : [p[0] + at[0], p[1] + at[1], p[2] + at[2]]), R = (n) => (turn180 ? [-n[0], n[1], -n[2]] : n.slice(0, 3));
  for (const n of D.getRoot().listNodes()) {
    const me = n.getMesh(); if (!me || !/^interior\|/.test(n.getName())) continue; const e = n.getExtras(), obj = e.obj || n.getName().split('|')[1]; const scr = screws && /^panelscrews/.test(obj); if ((!scr && skip?.test(obj)) || (only && !only.test(obj))) continue; const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of me.listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } } }
    const m = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2); if (!scr && (m[0] < B[0] || m[0] > B[1] || m[1] < B[2] || m[1] > B[3] || m[2] < B[4] || m[2] > B[5])) continue;
    for (const p of me.listPrimitives()) {
      const a = p.getAttribute('POSITION'), b = p.getAttribute('NORMAL'), u = p.getAttribute('TEXCOORD_0'), c = p.getAttribute('COLOR_0'), x = p.getIndices(), g = { P: [], N: [], U: [], I: [] }; if (c) g.C = [];
      for (let i = 0; i < a.getCount(); i++) { g.P.push(...T(a.getElement(i, v))); g.N.push(...R(b.getElement(i, v))); g.U.push(...(u ? u.getElement(i, [0, 0]) : [0, 0])); if (c) g.C.push(...c.getElement(i, [0, 0, 0, 0]).slice(0, 3)); } for (let i = 0; i < (x ? x.getCount() : a.getCount()); i++) g.I.push(x ? x.getScalar(i) : i);
      if (scr) { const I = []; for (let i = 0; i < g.I.length; i += 3) { const q = [0, 1, 2].map((k) => (a.getElement(g.I[i], v)[k] + a.getElement(g.I[i + 1], v)[k] + a.getElement(g.I[i + 2], v)[k]) / 3); if (q[0] > B[0] && q[0] < B[1] && q[2] > B[4] && q[2] < B[5]) I.push(g.I[i], g.I[i + 1], g.I[i + 2]); } if (!I.length) continue; const used = new Map(), h = { P: [], N: [], U: [], I: [], ...(c ? { C: [] } : {}) }; for (const i of I) { let j = used.get(i); if (j === undefined) { j = used.size; used.set(i, j); h.P.push(...g.P.slice(i * 3, i * 3 + 3)); h.N.push(...g.N.slice(i * 3, i * 3 + 3)); h.U.push(...g.U.slice(i * 2, i * 2 + 2)); if (c) h.C.push(...g.C.slice(i * 3, i * 3 + 3)); } h.I.push(j); } Object.assign(g, h); }
      const fg = (e.fg || []).map((r) => { const q = JSON.parse(JSON.stringify(r)); if (q.c) q.c = T(q.c); if (q.a && q.t !== 'textranslate') q.a = R(q.a); return q; }); out.push({ key: n.getName(), obj, mat: p.getMaterial(), fg, ...g });
    }
  }
  return out;
}
void fs;
