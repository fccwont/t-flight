// Helpers of pack_pa18.mjs: resolves the variant logic of a FlightGear aircraft (which objects, sub-models and animations exist for
// fixed settings) and writes AC3D files back. FG axes: x aft, y right, z up; AC3D -> FG = (ax, -az, ay).
import fs from 'node:fs';
import path from 'node:path';
import { parseAC, parseXML, kid, kids, txt, num } from './fgac.mjs';

// ---- conditions with fixed values: true / false, or null when a property is not in the table (a live value)
const alias = (a, props) => { let e = props; for (const p of a.replace(/^(\.\.\/)+/, '/').split('/').filter(Boolean)) { e = kid(e, p); if (!e) return a; } return e.text; };
export const propName = (e, props) => (e.attrs.alias ? alias(e.attrs.alias, props) : e.text).trim().replace(/^\//, '').replace(/\[0\]/g, '');
export function evalCond(el, props, FIX, unknown = new Set()) {
  const val = (e) => { if (e.tag === 'value') return isNaN(+e.text) ? e.text : +e.text; const n = propName(e, props); if (n in FIX) return FIX[n]; unknown.add(n); return null; };
  const and = (l) => (l.includes(false) ? false : l.includes(null) ? null : true), or = (l) => (l.includes(true) ? true : l.includes(null) ? null : false);
  const ev = (e) => {
    if (e.tag === 'and' || e.tag === 'condition') return and(e.kids.map(ev));
    if (e.tag === 'or') return or(e.kids.map(ev));
    if (e.tag === 'not') { const r = and(e.kids.map(ev)); return r === null ? null : !r; }
    if (e.tag === 'property') { const v = val(e); return v === null ? null : !!v; }
    const v = e.kids.filter((k) => k.tag === 'property' || k.tag === 'value').map(val); if (v.length < 2 || v.includes(null)) return null; const [a, b] = v;
    switch (e.tag) { case 'equals': return a === b; case 'not-equals': return a !== b; case 'less-than': return a < b; case 'greater-than': return a > b; case 'less-than-equals': return a <= b; case 'greater-than-equals': return a >= b; default: throw Error('condition ' + e.tag); }
  };
  return ev(el);
}

// ---- one model XML with its .ac and sub-models. Returns { file, props, ac, gone: Set of object names, live: Map name -> [select conditions], anims, subs }
export function readModel(file, ROOTDIR, acdir, FIX, unknown = new Set(), log = () => {}) {
  const props = parseXML(fs.readFileSync(file, 'latin1')), dir = path.dirname(file);
  const where = (p) => { p = p.trim(); const r = new RegExp('^Aircraft/' + acdir + '/', 'i'); if (r.test(p)) return path.join(ROOTDIR, p.replace(r, '')); const l = path.join(dir, p); return fs.existsSync(l) ? l : path.join(ROOTDIR, p); };
  const out = { file, props, ac: null, gone: new Set(), live: new Map(), anims: [], subs: [] }, p = txt(props, 'path'); if (p) out.ac = where(p);
  const groups = new Map(); // group or object name -> names of the drawn objects below it
  if (out.ac) { const go = (o, up) => { const U = o.name ? [o.name, ...up] : up; if (o.surfs.length) for (const n of U) (groups.get(n) || groups.set(n, new Set()).get(n)).add(o.name); o.kids.forEach((k) => go(k, U)); }; parseAC(out.ac).roots.forEach((r) => go(r, [])); }
  out.groups = groups;
  for (const a of kids(props, 'animation')) {
    const type = txt(a, 'type'), names = kids(a, 'object-name').map((o) => o.text), c = kid(a, 'condition'), r = c ? evalCond(c, props, FIX, unknown) : true;
    if (type === 'select') { for (const n of names) for (const o of groups.get(n) || []) { if (r === false) out.gone.add(o); else if (r === null) (out.live.get(o) || out.live.set(o, []).get(o)).push(c); } continue; }
    if (r === false) continue; out.anims.push({ type, names, el: a, live: r === null });
  }
  for (const m of kids(props, 'model')) {
    const sp = txt(m, 'path'), name = txt(m, 'name') || path.basename(sp, path.extname(sp)), c = kid(m, 'condition'), r = c ? evalCond(c, props, FIX, unknown) : true, f = where(sp), o = kid(m, 'offsets');
    const names = kids(m, 'name').map((x) => x.text); const gone = names.some((n) => kids(props, 'animation').some((a) => txt(a, 'type') === 'select' && kids(a, 'object-name').some((x) => x.text === n) && kid(a, 'condition') && evalCond(kid(a, 'condition'), props, FIX, unknown) === false));
    out.subs.push({ name, path: sp, file: f, on: r !== false && !gone, sure: r !== null, there: fs.existsSync(f), off: o ? ['x-m', 'y-m', 'z-m', 'pitch-deg', 'roll-deg', 'heading-deg'].map((k) => num(o, k)) : [0, 0, 0, 0, 0, 0] });
  }
  return out;
}

// ---- AC3D
const f6 = (x) => { const s = (+x).toFixed(6).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
export function writeAC(file, ac) {
  const L = ['AC3Db']; for (const m of ac.mats) L.push(`MATERIAL "${m.name}" rgb ${(m.rgb || [1, 1, 1]).join(' ')}  amb ${(m.amb || [1, 1, 1]).join(' ')}  emis ${(m.emis || [0, 0, 0]).join(' ')}  spec ${(m.spec || [0.2, 0.2, 0.2]).join(' ')}  shi ${m.shi}  trans ${m.trans}`);
  const go = (o) => {
    L.push(`OBJECT ${o.type}`); if (o.name) L.push(`name "${o.name}"`); if (o.loc.some((v) => v)) L.push('loc ' + o.loc.map(f6).join(' ')); if (o.crease !== 61) L.push('crease ' + o.crease);
    if (o.texture) { L.push(`texture "${o.texture}"`); if (o.texrep[0] !== 1 || o.texrep[1] !== 1) L.push('texrep ' + o.texrep.join(' ')); if (o.texoff[0] || o.texoff[1]) L.push('texoff ' + o.texoff.join(' ')); }
    if (o.verts.length) { L.push('numvert ' + o.verts.length); for (const v of o.verts) L.push(v.map(f6).join(' ')); }
    if (o.surfs.length) { L.push('numsurf ' + o.surfs.length); for (const s of o.surfs) { L.push('SURF 0x' + s.flags.toString(16), 'mat ' + s.mat, 'refs ' + s.refs.length); for (const r of s.refs) L.push(`${r[0]} ${f6(r[1])} ${f6(r[2])}`); } }
    L.push('kids ' + o.kids.length); o.kids.forEach(go);
  };
  ac.roots.forEach(go); fs.writeFileSync(file, L.join('\n') + '\n', 'latin1');
}
// keeps the drawn objects that pass; empty groups go
export function filterAC(ac, keep) { const go = (o) => { o.kids = o.kids.map(go).filter(Boolean); if (o.surfs.length && !keep(o)) { o.surfs = []; o.verts = []; } return o.type === 'world' || o.surfs.length || o.kids.length ? o : null; }; ac.roots = ac.roots.map(go).filter(Boolean); return ac; }
export const objects = (ac) => { const out = [], go = (o, loc) => { const l = o.loc.map((v, i) => v + loc[i]); if (o.surfs.length) out.push({ o, loc: l }); o.kids.forEach((k) => go(k, l)); }; ac.roots.forEach((r) => go(r, [0, 0, 0])); return out; };
export const fg = (v, l) => [v[0] + l[0], -(v[2] + l[2]), v[1] + l[1]];
export const box = ({ o, loc }) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const s of o.surfs) for (const r of s.refs) { const p = fg(o.verts[r[0]], loc); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[k]); b[k + 3] = Math.max(b[k + 3], p[k]); } } return b; };
// element back to text
export function xml(e, d = 0) { const a = Object.entries(e.attrs).map(([k, v]) => ` ${k}="${v}"`).join(''), t = e.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return `<${e.tag}${a}>${e.kids.length ? e.kids.map((k) => xml(k, d + 1)).join('') : t}</${e.tag}>${d < 2 ? '\n' : ''}`; }

// ---- UV islands of objects on one sheet, laid out again tightly. objs: [{ o, loc }], N: edge of the source sheet in pixels.
// Pixels: x = u N, y = (1 - v) N. Returns { rects: [{ x, y, w, h }], owner(surface) } ; `pad` pixels of margin around each island
export function islands(objs, N, pad = 3, only = () => true) {
  const M = new Uint8Array(N * N), polys = [], wrap = new Set();
  for (const q of objs) for (const s of q.o.surfs) {
    if ((s.flags & 15) !== 0 || s.refs.length < 3 || !only(q.o, s)) continue;
    let P = s.refs.map((r) => [(r[1] * q.o.texrep[0] + q.o.texoff[0]) * N, (1 - (r[2] * q.o.texrep[1] + q.o.texoff[1])) * N]);
    const fx = Math.floor((Math.min(...P.map((p) => p[0])) + 0.5) / N) * N, fy = Math.floor((Math.min(...P.map((p) => p[1])) + 0.5) / N) * N; if (fx || fy) { wrap.add(q.o.name); P = P.map((p) => [p[0] - fx, p[1] - fy]); }
    if (P.some((p) => p[0] > N + 1 || p[1] > N + 1)) wrap.add(q.o.name + '!');
    polys.push({ s, P, name: q.o.name });
  }
  const put = (x, y) => { if (x >= 0 && y >= 0 && x < N && y < N) M[y * N + x] = 1; };
  for (const { P } of polys) {
    for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), 1)); for (let k = 0; k <= n; k++) put(Math.floor(a[0] + ((b[0] - a[0]) * k) / n), Math.floor(a[1] + ((b[1] - a[1]) * k) / n)); }
    const y0 = Math.max(0, Math.floor(Math.min(...P.map((p) => p[1])))), y1 = Math.min(N - 1, Math.ceil(Math.max(...P.map((p) => p[1]))));
    for (let y = y0; y <= y1; y++) { const X = [], c = y + 0.5; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; if (a[1] <= c !== b[1] <= c) X.push(a[0] + ((c - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); } X.sort((a, b) => a - b); for (let i = 0; i + 1 < X.length; i += 2) for (let x = Math.max(0, Math.floor(X[i])); x < Math.min(N, X[i + 1]); x++) M[y * N + x] = 1; }
  }
  let used = 0; for (let i = 0; i < N * N; i++) used += M[i];
  // islands: connected after growing by pad (box distance), found on a grid of pad x pad cells
  const g = Math.max(2, pad * 2), G = Math.ceil(N / g), C = new Int32Array(G * G); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (M[y * N + x]) C[((y / g) | 0) * G + ((x / g) | 0)] = -1;
  const rects = []; for (let i = 0; i < G * G; i++) { if (C[i] !== -1) continue; const id = rects.length + 1, st = [i], b = [N, N, 0, 0]; C[i] = id; while (st.length) { const j = st.pop(), x = j % G, y = (j / G) | 0; b[0] = Math.min(b[0], x * g); b[1] = Math.min(b[1], y * g); b[2] = Math.max(b[2], x * g + g); b[3] = Math.max(b[3], y * g + g); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < G && Y < G && C[Y * G + X] === -1) { C[Y * G + X] = id; st.push(Y * G + X); } } } rects.push({ x: Math.max(0, b[0] - pad), y: Math.max(0, b[1] - pad), w: 0, h: 0, b }); }
  for (const r of rects) { r.w = Math.min(N, r.b[2] + pad) - r.x; r.h = Math.min(N, r.b[3] + pad) - r.y; }
  const at = new Map(); for (const { s, P } of polys) { const c = P[0], id = C[Math.min(G - 1, Math.max(0, (c[1] / g) | 0)) * G + Math.min(G - 1, Math.max(0, (c[0] / g) | 0))]; at.set(s, { r: rects[id - 1], P }); }
  return { rects, at, used, wrap, mask: M };
}
// MaxRects in the given order, lowest top edge first (left: leftmost edge first); rects get .X .Y .W .H; returns the height used or null
export function packRects(rects, W, H, k = 1, left = 0) {
  let F = [[0, 0, W, H]], top = 0;
  for (const r of rects) {
    const w = Math.ceil(r.w * k * (r.k ?? 1)), h = Math.ceil(r.h * k * (r.k ?? 1)); let best = null; for (const f of F) if (f[2] >= w && f[3] >= h) { const s = left ? [f[0] + w, f[1]] : [f[1] + h, f[0]]; if (!best || s[0] < best.s[0] || (s[0] === best.s[0] && s[1] < best.s[1])) best = { f, s }; } if (!best) return null;
    r.X = best.f[0]; r.Y = best.f[1]; r.W = w; r.H = h; top = Math.max(top, r.Y + h); const N = [];
    for (const f of F) { const [x, y, fw, fh] = f; if (r.X >= x + fw || r.X + w <= x || r.Y >= y + fh || r.Y + h <= y) { N.push(f); continue; } if (r.X > x) N.push([x, y, r.X - x, fh]); if (r.X + w < x + fw) N.push([r.X + w, y, x + fw - r.X - w, fh]); if (r.Y > y) N.push([x, y, fw, r.Y - y]); if (r.Y + h < y + fh) N.push([x, r.Y + h, fw, y + fh - r.Y - h]); }
    F = N.filter((a, i) => !N.some((b, j) => i !== j && b[0] <= a[0] && b[1] <= a[1] && b[0] + b[2] >= a[0] + a[2] && b[1] + b[3] >= a[1] + a[3] && (i > j || b[0] !== a[0] || b[1] !== a[1] || b[2] !== a[2] || b[3] !== a[3])));
  }
  return top;
}

// ---- fewer triangles for an over-detailed small part (welded by place, picture corner of the first use)
export async function simplify(o, target) {
  const { MeshoptSimplifier: M } = await import('meshoptimizer'); await M.ready; const at = new Map(), P = [], U = [], I = [], id = o.verts.map((v) => { const k = v.map((x) => Math.round(x * 2e5)).join(); if (!at.has(k)) { at.set(k, P.length / 3); P.push(...v); } return at.get(k); });
  let sum = 0; for (const s of o.surfs) { if ((s.flags & 15) !== 0) continue; for (let i = 2; i < s.refs.length; i++) for (const r of [s.refs[0], s.refs[i - 1], s.refs[i]]) { I.push(id[r[0]]); U[id[r[0]]] ??= [r[1], r[2]]; } sum++; }
  const [J, err] = M.simplify(new Uint32Array(I), new Float32Array(P), 3, target * 3, 0.2, []), f = o.surfs[0]; const n0 = o.surfs.length; o.verts = Array.from({ length: P.length / 3 }, (_, i) => P.slice(i * 3, i * 3 + 3)); o.surfs = []; for (let i = 0; i < J.length; i += 3) o.surfs.push({ flags: f.flags | 0x10, mat: f.mat, refs: [0, 1, 2].map((k) => [J[i + k], ...U[J[i + k]]]) });
  console.log('  simplified', o.name, n0, 'faces ->', o.surfs.length, 'triangles, error', err.toFixed(4)); return o;
}

// ---- polygons to triangles, the same way ac2glb.mjs does it (ear clipping for hollow outlines); tri(): list of refs, three per triangle
function triangulate(pts, n) {
  const N = pts.length;
  const fan = () => { const t = []; for (let k = 1; k < N - 1; k++) t.push([0, k, k + 1]); return t; };
  if (N <= 3) return fan();
  // project on the plane of the dominant normal axis, keeping the winding of the normal
  const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const u = (ax + 1) % 3, w = (ax + 2) % 3, sg = n[ax] >= 0 ? 1 : -1;
  const p2 = pts.map((p) => [p[u], p[w] * sg]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  let convex = true;
  for (let i = 0; i < N && convex; i++) if (cross(p2[i], p2[(i + 1) % N], p2[(i + 2) % N]) < -1e-12) convex = false;
  if (convex) return fan();
  const idx = [...Array(N).keys()], tris = [];
  const inTri = (p, a, b, c) => cross(a, b, p) >= -1e-14 && cross(b, c, p) >= -1e-14 && cross(c, a, p) >= -1e-14;
  let guard = 0;
  while (idx.length > 3 && guard++ < N * N) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = p2[ia], b = p2[ib], c = p2[ic];
      if (cross(a, b, c) <= 1e-14) continue; // reflex (or degenerate) corner
      let ok = true;
      for (const j of idx) if (j !== ia && j !== ib && j !== ic && inTri(p2[j], a, b, c) && !(p2[j][0] === a[0] && p2[j][1] === a[1]) && !(p2[j][0] === c[0] && p2[j][1] === c[1])) { ok = false; break; }
      if (!ok) continue;
      tris.push([ia, ib, ic]);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  else if (idx.length > 3) for (let k = 1; k < idx.length - 1; k++) tris.push([idx[0], idx[k], idx[k + 1]]);
  return tris;
}
export const newell = (P) => { const n = [0, 0, 0]; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } const l = Math.hypot(...n); return l < 1e-14 ? null : n.map((x) => x / l); };
export const tri = (o, loc, s) => { const P = s.refs.map((r) => fg(o.verts[r[0]], loc)), n = newell(P); return n ? triangulate(P, n).flat().map((i) => s.refs[i]) : []; };

// ====================================================================================================== work on the converted glTF
const nodesOf = (doc) => doc.getRoot().listNodes().filter((n) => n.getMesh());
// the converter's instrument pages hold every source picture whole, unused ones too, at the source's size: only the used pieces, no finer than
// `cap` texels per metre, go onto one page; all page materials become one (plus its two-sided twin)
export async function repage(doc, sharp, { cap = 7000, W = 2048, pad = 4 } = {}) {
  const R = doc.getRoot(), mats = R.listMaterials().filter((m) => /^atlas\d+a?(_ds)?$/.test(m.getName())), pages = [...new Set(mats.map((m) => m.getBaseColorTexture()))], prims = nodesOf(doc).flatMap((n) => n.getMesh().listPrimitives()).filter((p) => mats.includes(p.getMaterial())), rects = [], C = 8;
  for (const t of pages) {
    const [w, h] = t.getSize(), gw = Math.ceil(w / C) + 1, gh = Math.ceil(h / C) + 1, id = new Int32Array(gw * gh), T = []; t._raw = await sharp(Buffer.from(t.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const p of prims) if (p.getMaterial().getBaseColorTexture() === t) { const U = p.getAttribute('TEXCOORD_0'), P = p.getAttribute('POSITION'), I = p.getIndices(), n = I ? I.getCount() : U.getCount();
      for (let i = 0; i < n; i += 3) {
        const v = [0, 1, 2].map((k) => (I ? I.getScalar(i + k) : i + k)), u = v.map((j) => { const e = U.getElement(j, []); return [e[0] * w, e[1] * h]; }), q = v.map((j) => P.getElement(j, [])), a = q[1].map((x, k) => x - q[0][k]), b = q[2].map((x, k) => x - q[0][k]);
        const e = { p, v, b: [Math.min(...u.map((x) => x[0])), Math.min(...u.map((x) => x[1])), Math.max(...u.map((x) => x[0])), Math.max(...u.map((x) => x[1]))], A: Math.abs((u[1][0] - u[0][0]) * (u[2][1] - u[0][1]) - (u[2][0] - u[0][0]) * (u[1][1] - u[0][1])), S: Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) }; T.push(e);
        for (let y = Math.max(0, Math.floor(e.b[1] / C)); y <= Math.min(gh - 1, Math.floor(e.b[3] / C)); y++) for (let x = Math.max(0, Math.floor(e.b[0] / C)); x <= Math.min(gw - 1, Math.floor(e.b[2] / C)); x++) id[y * gw + x] = -1;
      } }
    let n = 0; const own = []; // pieces: cells that touch
    for (let s = 0; s < id.length; s++) if (id[s] === -1) { id[s] = ++n; const q = [s]; own[n] = { t, w: 0, b: [1e9, 1e9, -1e9, -1e9], A: 0, S: 0, T: [] }; while (q.length) { const c = q.pop(), x = c % gw, y = (c / gw) | 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < gw && Y < gh && id[Y * gw + X] === -1) { id[Y * gw + X] = n; q.push(Y * gw + X); } } } }
    for (const e of T) { const r = own[id[Math.max(0, Math.floor(e.b[1] / C)) * gw + Math.max(0, Math.floor(e.b[0] / C))]]; r.T.push(e); r.A += e.A; r.S += e.S; for (const k of [0, 1]) { r.b[k] = Math.min(r.b[k], e.b[k]); r.b[k + 2] = Math.max(r.b[k + 2], e.b[k + 2]); } }
    for (const r of own.slice(1)) { r.k = r.A > 0 && r.S > 0 ? Math.max(0.2, Math.min(1, cap / Math.sqrt(r.A / r.S))) : 1; const m = Math.ceil(pad / r.k); r.x = Math.max(0, Math.floor(r.b[0]) - m); r.y = Math.max(0, Math.floor(r.b[1]) - m); r.w = Math.min(w, Math.ceil(r.b[2]) + m) - r.x; r.h = Math.min(h, Math.ceil(r.b[3]) + m) - r.y; rects.push(r); }
  }
  let best = null; for (const cmp of [(a, b) => b.h * b.k - a.h * a.k, (a, b) => b.w * b.h * b.k ** 2 - a.w * a.h * a.k ** 2, (a, b) => Math.max(b.w, b.h) * b.k - Math.max(a.w, a.h) * a.k]) { const L = [...rects].sort(cmp), H = packRects(L, W, 8192, 1, 0); if (H && (!best || H < best.H)) best = { H, L }; }
  const H = Math.ceil(packRects(best.L, W, 8192, 1, 0) / 16) * 16, parts = [], uv = new Map();
  for (const r of rects) {
    const { data, info } = r.t._raw; parts.push({ input: await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 }, limitInputPixels: false }).extract({ left: r.x, top: r.y, width: r.w, height: r.h }).resize(r.W, r.H, { fit: 'fill' }).png({ compressionLevel: 1 }).toBuffer(), left: r.X, top: r.Y });
    const [w, h] = r.t.getSize(); for (const { p, v } of r.T) { let q = uv.get(p); if (!q) uv.set(p, (q = { a: Float32Array.from({ length: p.getAttribute('TEXCOORD_0').getCount() * 2 }), done: new Uint8Array(p.getAttribute('TEXCOORD_0').getCount()) })); for (const j of v) if (!q.done[j]) { q.done[j] = 1; const e = p.getAttribute('TEXCOORD_0').getElement(j, []); q.a[j * 2] = (r.X + ((e[0] * w - r.x) * r.W) / r.w) / W; q.a[j * 2 + 1] = (r.Y + ((e[1] * h - r.y) * r.H) / r.h) / H; } }
  }
  const png = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(parts).png({ compressionLevel: 1 }).toBuffer(), img = await sharp(png).webp({ quality: 92, alphaQuality: 100, effort: 5 }).toBuffer();
  for (const [p, q] of uv) p.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(q.a).setBuffer(R.listBuffers()[0]));
  const tex = doc.createTexture('atlas0a').setImage(img).setMimeType('image/webp'), one = [0, 1].map((ds) => mats[0].clone().setName(ds ? 'atlas0a_ds' : 'atlas0a').setDoubleSided(!!ds).setBaseColorTexture(tex).setAlphaMode('MASK').setAlphaCutoff(0.4));
  for (const p of prims) p.setMaterial(one[+p.getMaterial().getDoubleSided()]); for (const m of mats) m.dispose(); for (const t of pages) t.dispose(); for (const m of one) if (!prims.some((p) => p.getMaterial() === m)) m.dispose();
  return `instrument page ${W}x${H}, ${rects.length} pieces, ${(img.length / 1024).toFixed(0)} kB`;
}
// one white material per own sheet (the source's grey and black factors belong to its old picture); two: keep a two-sided twin
export function mergeMats(doc, re, two = true) {
  const M = new Map(), n0 = doc.getRoot().listMaterials().length; for (const n of nodesOf(doc)) for (const p of n.getMesh().listPrimitives()) { const m = p.getMaterial(); if (!re.test(m.getName())) continue; const k = m.getName() + (two ? +m.getDoubleSided() : ''); if (!M.has(k)) M.set(k, m.setBaseColorFactor([1, 1, 1, 1])); if (!two && m.getDoubleSided()) M.get(k).setDoubleSided(true); p.setMaterial(M.get(k)); }
  for (const m of doc.getRoot().listMaterials()) if (re.test(m.getName()) && ![...M.values()].includes(m)) m.dispose(); return n0 - doc.getRoot().listMaterials().length;
}
// baked light of parts that lie behind a cut-out of their dial (seen through it, but hidden from the light by the closed corners of the bake):
// at least k times that of the dial's face. L: [[node name test, name of the face node], ...]
export function litBehind(doc, L, k = 0.88) {
  const nodes = nodesOf(doc), all = (n) => n.getMesh().listPrimitives().map((p) => p.getAttribute('_LIT')).filter(Boolean), med = (l) => l.sort((a, b) => a - b)[l.length >> 1]; let c = 0;
  for (const [re, face] of L) { const f = nodes.find((n) => n.getName() === face), V = all(f).flatMap((a) => Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, []))), m = [0, 1, 2, 3].map((j) => med(V.map((v) => v[j])) * k); for (const n of nodes) if (re.test(n.getName())) { c++; for (const a of all(n)) for (let i = 0; i < a.getCount(); i++) a.setElement(i, a.getElement(i, []).map((v, j) => Math.max(v, m[j]))); } } return c;
}
// conditions that never change here (which variant) and material records (the game does its own) leave the animation lists
export function settle(doc, re) {
  const props = (c, out = []) => { if (c?.t === 'property') out.push(c.v); for (const k of c?.k || []) props(k, out); return out; }; let n = 0;
  for (const o of doc.getRoot().listNodes()) { const x = o.getExtras(); if (!x?.fg) continue; const fg = x.fg.filter((a) => a.t !== 'material' && !(a.t === 'select' && props(a.cond).every((p) => re.test(p)))); n += x.fg.length - fg.length; o.setExtras({ ...x, fg: fg.map(({ objs, ...a }) => a) }); } return n;
}
