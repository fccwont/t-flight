// Modelling kit for cockpit panels (grown out of su35_kit.mjs): a panel is described once, in millimetres (u right, v up, w towards
// the pilot), and gives solid parts with rounded edges, a sharp picture with lettering, contact shadows and worn edges made from
// the heights of the same parts, and the animation records of its keys, knobs, switches, needles and drums.
//   new Kit({ id: 'f117', px: 5 })   id: first part of its properties (f117/sw/..), px: picture points per millimetre (4096 px a side)
import * as THREE from '../../../vendor/three/build/three.module.js';

export const ATLAS = 4096, RAD = Math.PI / 180;
const FONT = 'Bahnschrift', esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), f2 = (x) => +x.toFixed(3);

// ---------------------------------------------------------------------------------------------------- outlines (counter-clockwise)
export function box(u, v, w, h, r = 0, n = 3) {
  const x0 = u - w / 2, x1 = u + w / 2, y0 = v - h / 2, y1 = v + h / 2; if (!r) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; const R = Array.isArray(r) ? r : [r, r, r, r], o = [];
  [[x1, y0, -90, 0], [x1, y1, 0, 1], [x0, y1, 90, 2], [x0, y0, 180, 3]].forEach(([cx, cy, a, k]) => { const q = R[k]; if (q < 0) { const c = -q; if (k === 0) o.push([cx - c, cy], [cx, cy + c]); else if (k === 1) o.push([cx, cy - c], [cx - c, cy]); else if (k === 2) o.push([cx + c, cy], [cx, cy - c]); else o.push([cx, cy + c], [cx + c, cy]); return; } if (!q) { o.push([cx, cy]); return; } const px = cx + (cx === x1 ? -q : q), py = cy + (cy === y1 ? -q : q); for (let i = 0; i <= n; i++) { const t = (a + (90 * i) / n) * RAD; o.push([px + q * Math.cos(t), py + q * Math.sin(t)]); } }); return o; // r < 0: corner cut at 45 degrees
}
export const circle = (u, v, r, n = 20) => Array.from({ length: n }, (_, i) => [u + r * Math.cos((i / n) * 2 * Math.PI), v + r * Math.sin((i / n) * 2 * Math.PI)]);
export const ribbed = (u, v, r, d, k = 18) => Array.from({ length: k * 4 }, (_, i) => { const a = (i / (k * 4)) * 2 * Math.PI, q = i % 4 < 2 ? r : r - d; return [u + q * Math.cos(a), v + q * Math.sin(a)]; });
// polygon with rounded corners (r per corner or one for all)
export function rounded(P, r, n = 4) { const o = [], N = P.length; for (let i = 0; i < N; i++) { const a = P[(i + N - 1) % N], b = P[i], c = P[(i + 1) % N], q = Array.isArray(r) ? r[i] : r; if (!q) { o.push(b); continue; } const l1 = Math.hypot(a[0] - b[0], a[1] - b[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]), d1 = [(a[0] - b[0]) / l1, (a[1] - b[1]) / l1], d2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2], ang = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]))), t = Math.min(q / Math.tan(ang / 2), l1 * 0.48, l2 * 0.48), p = [b[0] + d1[0] * t, b[1] + d1[1] * t], s = [b[0] + d2[0] * t, b[1] + d2[1] * t]; for (let k = 0; k <= n; k++) { const x = k / n, m = 1 - x; o.push([m * m * p[0] + 2 * m * x * b[0] + x * x * s[0], m * m * p[1] + 2 * m * x * b[1] + x * x * s[1]]); } } return o; }

// ---------------------------------------------------------------------------------------------------- triangles with normals: { P: [[x,y,z]..], N: [..] } (three in a row = one face)
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// plate from w0 up to w1 with a rounded upper edge (bev); no underside. Flat faces keep their exact normals, the rounding runs smoothly from one to the other
export function solid(P, holes, w0, w1, bev = 0, seg = 2, crease = 40) {
  const S = new THREE.Shape(P.map((p) => new THREE.Vector2(...p))); for (const h of holes || []) S.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(...p)))); const b = Math.min(bev, (w1 - w0) * 0.9);
  const g = new THREE.ExtrudeGeometry(S, { depth: w1 - w0 - b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: seg, curveSegments: 4 }), A = g.attributes.position, T = [];
  for (let i = 0; i < A.count; i += 3) { const v = [0, 1, 2].map((k) => [A.getX(i + k), A.getY(i + k), A.getZ(i + k)]), n = cross(sub(v[1], v[0]), sub(v[2], v[0])), l = Math.hypot(...n); if (l < 1e-9) continue; const m = [n[0] / l, n[1] / l, n[2] / l]; if (m[2] < -0.02 || v.every((q) => q[2] < 1e-6 && b > 0)) continue; T.push({ v, m, l, c: m[2] > 0.995 ? 0 : Math.abs(m[2]) < 0.03 ? 1 : 2 }); }
  const at = new Map(), key = (q) => `${Math.round(q[0] * 500)},${Math.round(q[1] * 500)},${Math.round(q[2] * 500)}`; for (const t of T) for (const q of t.v) { const k = key(q); if (!at.has(k)) at.set(k, []); at.get(k).push(t); } const cos = Math.cos(crease * RAD), avg = (L, m) => { const s = [0, 0, 0]; for (const t of L) if (t.m[0] * m[0] + t.m[1] * m[1] + t.m[2] * m[2] > cos) for (let k = 0; k < 3; k++) s[k] += t.m[k] * t.l; return nrm(s); };
  const o = { P: [], N: [] }; for (const t of T) for (const q of t.v) { const L = at.get(key(q)); let n = t.m; if (t.c === 1) n = avg(L.filter((x) => x.c === 1), t.m); else if (t.c === 2) { const sd = L.filter((x) => x.c === 1 && x.m[0] * t.m[0] + x.m[1] * t.m[1] > 0.3); n = L.some((x) => x.c === 0) ? [0, 0, 1] : sd.length ? avg(sd, nrm([t.m[0], t.m[1], 0])) : avg(L, t.m); } o.P.push([q[0], q[1], q[2] + w0]); o.N.push(n); }
  return o;
}
// turned part: profile [[radius, w] ...] from the foot to the tip, sharp where the profile bends by more than crease degrees
export function lathe(Q, n = 16, crease = 38) {
  const o = { P: [], N: [] }, S = []; for (let i = 0; i + 1 < Q.length; i++) { const dr = Q[i + 1][0] - Q[i][0], dw = Q[i + 1][1] - Q[i][1], l = Math.hypot(dr, dw) || 1; S.push([dw / l, -dr / l]); } const mix = (i, j) => { if (j < 0 || j >= S.length) return S[i]; const d = S[i][0] * S[j][0] + S[i][1] * S[j][1]; if (d < Math.cos(crease * RAD)) return S[i]; const a = S[i][0] + S[j][0], b = S[i][1] + S[j][1], l = Math.hypot(a, b); return [a / l, b / l]; };
  for (let i = 0; i < S.length; i++) { const [r0, w0] = Q[i], [r1, w1] = Q[i + 1], a = mix(i, i - 1), b = mix(i, i + 1); for (let k = 0; k < n; k++) { const t0 = (k / n) * 2 * Math.PI, t1 = ((k + 1) / n) * 2 * Math.PI, p = (r, t, w) => [r * Math.cos(t), r * Math.sin(t), w], m = (s, t) => [s[0] * Math.cos(t), s[0] * Math.sin(t), s[1]]; if (r0 > 1e-6) { o.P.push(p(r0, t0, w0), p(r0, t1, w0), p(r1, t1, w1)); o.N.push(m(a, t0), m(a, t1), m(b, t1)); } if (r1 > 1e-6) { o.P.push(p(r0, t0, w0), p(r1, t1, w1), p(r1, t0, w1)); o.N.push(m(a, t0), m(b, t1), m(b, t0)); } } }
  return o;
}
// strip of quads between rows of points (rows equally long), smooth along both ways except where the rows are marked sharp
export function skin(rows, crease = 40, flip = false) {
  const T = [], R = rows.length, C = rows[0].length; for (let i = 0; i + 1 < R; i++) for (let k = 0; k + 1 < C; k++) { const a = rows[i][k], b = rows[i][k + 1], c = rows[i + 1][k + 1], d = rows[i + 1][k]; for (const v of flip ? [[a, c, b], [a, d, c]] : [[a, b, c], [a, c, d]]) { const n = cross(sub(v[1], v[0]), sub(v[2], v[0])), l = Math.hypot(...n); if (l > 1e-12) T.push({ v, m: nrm(n), l }); } }
  return smooth(T, crease);
}
export function smooth(T, crease = 40, q = 2e4) { const at = new Map(), key = (p) => p.map((x) => Math.round(x * q)).join(); for (const t of T) for (const p of t.v) { const k = key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(t); } const cos = Math.cos(crease * RAD), o = { P: [], N: [] }; for (const t of T) for (const p of t.v) { const s = [0, 0, 0]; for (const x of at.get(key(p))) if (x.m[0] * t.m[0] + x.m[1] * t.m[1] + x.m[2] * t.m[2] > cos) for (let k = 0; k < 3; k++) s[k] += x.m[k] * x.l; o.P.push(p); o.N.push(nrm(s)); } return o; }
export const move = (g, M) => { const n = new THREE.Matrix3().getNormalMatrix(M), v = new THREE.Vector3(), flip = M.determinant() < 0, o = { P: g.P.map((p) => v.set(...p).applyMatrix4(M).toArray()), N: g.N.map((p) => v.set(...p).applyMatrix3(n).normalize().toArray()) }; if (g.U) o.U = g.U.slice(); if (flip) for (let i = 0; i < o.P.length; i += 3) for (const L of [o.P, o.N, o.U]) if (L) [L[i + 1], L[i + 2]] = [L[i + 2], L[i + 1]]; return o; };

// ---------------------------------------------------------------------------------------------------- the kit
export class Kit {
  constructor({ id = 'pit', px = 5, lite = false } = {}) { this.id = id; this.px = px; this.lite = lite; this.size = ATLAS / px; this.svg = []; this.hgt = []; this.stat = { P: [], N: [], U: [] }; this.parts = []; this.screens = []; this.patches = {}; this.room = []; this._px = 4; this._py = this.size - 64; }
  // free rectangles of the picture (mm) for lit legends, digits, cards; sheet(w, h): a piece of it to draw on
  spare(x, y, w, h) { this.room.push({ x, y, w, h, cx: 0, cy: 0, row: 0 }); return this; }
  sheet(w, h, bg = null) { for (const r of this.room) { if (r.cx + w > r.w) { if (w > r.w) continue; if (r.cy + r.row + h > r.h) continue; r.cx = 0; r.cy += r.row; r.row = 0; } if (r.cy + h > r.h) continue; const s = new Face(this, '', w, h, r.x + r.cx, r.y + r.cy, { o: [0, 0, 0] }); r.cx += w + 1.2; r.row = Math.max(r.row, h + 1.2); if (bg) s.paint(box(w / 2, h / 2, w, h), bg); return s; } throw new Error(`no room for ${w} x ${h} mm in the picture`); }
  // digits one below the other (9 0 1 .. 9 0 1), h: distance from one to the next
  strip({ w = 5, h = 8, size = h * 0.72, fill = '#eef0ea', bg = '#060708', weight = 400, sx = 0.95 } = {}) { const s = this.sheet(w, h * 12, bg); for (let i = 0; i < 12; i++) s.text(w / 2, h * (11.5 - i), String((i + 9) % 10), size, { fill, weight, sx }); return { s, w, h }; }
  // plain colours: a square of 56 mm with a little life in it; uv(name) -> function(point in metres) for parts that are not on a panel
  patch(name, color) { const x = this._px, y = this._py; this._px += 60; if (this._px + 58 > this.size) { this._px = 4; this._py -= 60; } this.patches[name] = [x + 3, y + 3]; this.svg.push(`<rect x="${x}" y="${y}" width="58" height="58" fill="${color}"/>`); this.hgt.push(`<rect x="${x}" y="${y}" width="58" height="58" fill="#404040"/>`); return this; }
  uv(name, k = 40) { const [x, y] = this.patches[name], L = 50, tri = (t) => Math.abs((((t % (2 * L)) + 2 * L) % (2 * L)) - L); const S = this.size; return (p) => [(x + 1 + tri(p[0] * k * 1.3 + p[2] * k * 0.7)) / S, (y + 1 + tri(p[1] * k * 1.1 + p[2] * k * 0.4)) / S]; }
  add(g, uvf, to = this.stat) { for (let i = 0; i < g.P.length; i++) { to.P.push(g.P[i]); to.N.push(g.N[i]); to.U.push(g.U ? g.U[i] : uvf(g.P[i])); } return to; }
  face(name, W, H, rx, ry, M) { return new Face(this, name, W, H, rx, ry, M); }
  // moving or clickable part: g in metres
  part(obj, g, fg) { this.parts.push({ obj, g, fg }); }
}

export class Face {
  // origin o (metres) = middle of the panel, tilt: degrees, upper edge leans away; yaw: turned towards the left (+)
  // or explicitly: at = point of the lower left corner (u = v = 0), U and V = directions
  constructor(kit, name, W, H, rx, ry, { o, tilt = 0, yaw = 0, roll = 0, at, U, V }) {
    Object.assign(this, { kit, name, W, H, rx, ry }); if (U) { const x = nrm(U), n = nrm(cross(x, V)), y = cross(n, x); this.M = new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...n)).setPosition(...at).multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001)); } else this.M = new THREE.Matrix4().makeTranslation(...o).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-tilt * RAD, yaw * RAD, roll * RAD, 'YXZ'))).multiply(new THREE.Matrix4().makeScale(0.001, 0.001, 0.001)).multiply(new THREE.Matrix4().makeTranslation(-W / 2, -H / 2, 0));
    const e = this.M.elements; this.n = nrm([e[8], e[9], e[10]]); this.uAx = nrm([e[0], e[1], e[2]]); this.vAx = nrm([e[4], e[5], e[6]]);
  }
  at(u, v, w = 0) { return new THREE.Vector3(u, v, w).applyMatrix4(this.M).toArray(); }
  _g(s) { this.kit.svg.push(`<g transform="translate(${f2(this.rx)},${f2(this.ry)})">${s}</g>`); return this; }
  _h(s) { this.kit.hgt.push(`<g transform="translate(${f2(this.rx)},${f2(this.ry)})">${s}</g>`); return this; }
  poly(P) { return P.map(([u, v], i) => `${i ? 'L' : 'M'}${f2(u)} ${f2(this.H - v)}`).join('') + 'Z'; }
  // colour under / on a part; height w (mm) for contact shadows and worn edges
  paint(P, fill, { holes = [], w = null, stroke = null, sw = 0, op = 1 } = {}) { const d = [P, ...holes].map((q) => this.poly(q)).join(''); if (fill || stroke) this._g(`<path d="${d}" fill-rule="evenodd" fill="${fill || 'none'}" fill-opacity="${op}"${stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}/>`); if (w !== null) this._h(`<path d="${d}" fill-rule="evenodd" fill="rgb(${[w, w, w].map((x) => Math.max(0, Math.min(255, Math.round(64 + x * 9)))).join()})"/>`); return this; }
  uvAt = (p) => { const q = this._inv ||= this.M.clone().invert(), v = new THREE.Vector3(...p).applyMatrix4(q); return [(this.rx + Math.max(0.3, Math.min(this.W - 0.3, v.x))) / this.kit.size, (this.ry + Math.max(0.3, Math.min(this.H - 0.3, this.H - v.y))) / this.kit.size]; };
  put(g, to, patch) { return this.kit.add(move(g, this.M), patch ? this.kit.uv(patch) : this.uvAt, to); }
  // raised plate with colour
  plate(P, w0, w1, bev, fill, { holes = [], to, seg = 2, patch, shade = true } = {}) { if (fill) this.paint(P, fill, { holes, w: shade ? w1 : null }); return this.put(solid(P, holes, w0, w1, bev, seg), to, patch); }
  text(u, v, s, h, { fill = '#e8ece8', al = 'middle', rot = 0, weight = 400, ls = 0, op = 1, sx = 1 } = {}) { const fs = h / 0.71; this._g(`<text transform="translate(${f2(u)},${f2(this.H - v)}) rotate(${rot}) scale(${sx},1)" y="${f2(h / 2)}" font-family="${FONT}" font-size="${f2(fs)}" font-weight="${weight}" text-anchor="${al}" fill="${fill}" fill-opacity="${op}"${ls ? ` letter-spacing="${ls}"` : ''}>${esc(s)}</text>`); return this; }
  line(u0, v0, u1, v1, w = 0.5, stroke = '#e8ece8', cap = 'butt') { return this._g(`<line x1="${f2(u0)}" y1="${f2(this.H - v0)}" x2="${f2(u1)}" y2="${f2(this.H - v1)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="${cap}"/>`); }
  // three-armed mark of the display keys; a: direction of the stem (degrees)
  wye(u, v, a, r = 3, w = 1, c = '#86efa8') { for (const d of [0, 122, -122]) { const t = (a + d) * RAD; this.line(u, v, u + Math.cos(t) * r, v + Math.sin(t) * r, w, c, 'round'); } return this; }
  // slotted fastener
  screw(u, v, r = 2.2, w = 0, slot = 35, fill = '#8d959a') { this.paint(circle(u, v, r + 0.9), '#000000', { op: 0.35 }).paint(circle(u, v, r), fill, { w: w + 0.6 }); const c = Math.cos(slot * RAD) * r * 0.86, s = Math.sin(slot * RAD) * r * 0.86; this.line(u - c, v - s, u + c, v + s, r * 0.32, '#14171a'); this.put(solid(circle(u, v, r, this.kit.lite ? 8 : 14), null, w - 0.3, w + 0.8, 0.45, 1)); return this; }
  // key: cap with its own movement (1 mm), property <id>/k/<name>. draw(face): lettering on the cap
  key(name, u, v, kw, kh, { w0 = 0, h = 2.2, r = 1.4, bev = 0.7, fill = '#141618', rim = '#050607', gap = 0.8, act = true, lamp = null, draw } = {}) {
    if (rim) this.paint(box(u, v, kw + gap * 2, kh + gap * 2, r + gap), rim, { w: w0 - 1.6 }); const P = box(u, v, kw, kh, r, 3); this.paint(P, fill, { w: w0 + h }); draw?.(this, u, v); const g = { P: [], N: [], U: [] }; this.put(solid(P, null, w0 - 1, w0 + h, bev, 2), g);
    const id = `k_${name}`, p = `${this.kit.id}/k/${name}`; this.kit.part(id, g, [...(lamp ? [{ t: 'material', cond: { t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: `${this.kit.id}/lamp/${lamp}` }, { t: 'value', v: 1 }] }] }, em: [1, 1, 1] }] : []), ...(act ? [{ t: 'translate', p, f: -0.0011, a: this.n }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-assign', p, v: 1 }] }] }] : lamp ? [] : [{ t: 'keep' }])]); return this;
  }
  // round ribbed knob with a pointer; steps: property-adjust between lo and hi, sweep in degrees
  knob(name, u, v, r, { h = 13, ribs = 20, w0 = 0, fill = '#17191b', lo = 0, hi = 1, step = 0.1, from = -140, to = 140, mark = '#e8ece8', prop, cap = 0.72 } = {}) {
    this.paint(circle(u, v, r + 1.2), '#000000', { op: 0.5, w: w0 - 0.5 }); this.paint(circle(u, v, r), fill, { w: w0 + h }); if (mark) this.line(u, v + r * 0.25, u, v + r * 0.96, Math.max(0.7, r * 0.12), mark); const g = { P: [], N: [], U: [] }, L = this.kit.lite; this.put(solid(circle(u, v, r + 0.6, L ? 14 : 28), null, w0 - 0.3, w0 + 1.6, 0.5, 1), g); this.put(solid(ribbed(u, v, r, r * 0.085, L ? Math.min(ribs, 12) : ribs), null, w0 + 1.2, w0 + h, 0.9, L ? 1 : 2, 30), g); if (cap) this.put(solid(circle(u, v, r * cap, L ? 14 : 24), null, w0 + h - 0.4, w0 + h + 0.7, 0.5, 1), g);
    const p = prop || `${this.kit.id}/n/${name}`, c = this.at(u, v, 0); this.kit.part(`n_${name}`, g, [{ t: 'knob', p, interp: [[lo, -from], [hi, -to]], c, a: this.n, act: [{ btn: '0', b: [{ cmd: 'property-adjust', p, f: step, min: lo, max: hi }] }] }]); return this;
  }
  // toggle: nut on the panel, bat lever that turns about the u axis (vertical = true) or the v axis. pos: values from one end to the other, ang: degrees at each end
  toggle(name, u, v, { r = 1, tip = 'tip', pos = [0, 1], ang = 24, vertical = true, w0 = 0, prop, len = 17, big = 1 } = {}) {
    this.paint(circle(u, v, 6.6 * r), '#000000', { op: 0.4 }); this.paint(circle(u, v, 5.6 * r), '#7b8287', { w: w0 + 1 }); const T = new THREE.Matrix4().makeTranslation(u, v, w0), k = r * big; this.put(move(solid(box(0, 0, 10.4 * r, 10.4 * r, -3, 1), null, -0.2, 1.8 * r, 0.5, 1), T), undefined, 'steel'); this.put(move(lathe([[4.1 * r, 1.4], [4.1 * r, 5.2 * r], [3.4 * r, 5.8 * r], [0, 5.8 * r]], this.kit.lite ? 10 : 16), T), undefined, 'steel');
    const g = { P: [], N: [], U: [] }; this.put(move(lathe([[1.5 * k, 3], [1.35 * k, 6], [2.0 * k, len * r * 0.62], [2.05 * k, len * r * 0.66]], this.kit.lite ? 8 : 14, 50), T), g, 'steel'); this.put(move(lathe([[2.15 * k, len * r * 0.66], [2.65 * k, len * r * 0.9], [2.45 * k, len * r * 1.0], [1.5 * k, len * r * 1.06], [0, len * r * 1.08]], this.kit.lite ? 9 : 14, 60), T), g, tip);
    const p = prop || `${this.kit.id}/sw/${name}`, a = vertical ? this.uAx : this.vAx, s = vertical ? -1 : 1; this.kit.part(`t_${name}`, g, [{ t: 'rotate', p, interp: [[pos[0], -ang * s], [pos[pos.length - 1], ang * s]], c: this.at(u, v, w0 + 2.5), a }, { t: 'pick', act: [{ btn: '0', b: [pos.length > 2 ? { cmd: 'property-adjust', p, f: 1, min: pos[0], max: pos[pos.length - 1] } : { cmd: 'property-toggle', p }] }] }]); return this;
  }
  // window of a display: flat picture, drawn by the game
  screen(obj, u, v, w, h, w0) { this.kit.screens.push({ obj, P: [[u - w / 2, v - h / 2, w0], [u + w / 2, v - h / 2, w0], [u + w / 2, v + h / 2, w0], [u - w / 2, v + h / 2, w0]].map((p) => this.at(...p)), n: this.n }); return this; }
  // ------------------------------------------------------------------------------------------------ dials
  // point on a dial, angle a in degrees clockwise from the top
  pol(u, v, r, a) { return [u + Math.sin(a * RAD) * r, v + Math.cos(a * RAD) * r]; }
  tick(u, v, r0, r1, a, w = 0.4, c = '#e8ece8') { return this.line(...this.pol(u, v, r0, a), ...this.pol(u, v, r1, a), w, c); }
  ticks(u, v, r0, r1, a0, a1, n, w = 0.4, c = '#e8ece8') { for (let i = 0; i <= n; i++) this.tick(u, v, r0, r1, a0 + ((a1 - a0) * i) / n, w, c); return this; }
  arc(u, v, r, a0, a1, w = 0.5, c = '#e8ece8') { const p = this.pol(u, v, r, a0), q = this.pol(u, v, r, a1); return this._g(`<path d="M${f2(p[0])} ${f2(this.H - p[1])}A${f2(r)} ${f2(r)} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${f2(q[0])} ${f2(this.H - q[1])}" fill="none" stroke="${c}" stroke-width="${w}"/>`); }
  // texts round a dial: [[angle, text] ...]
  round(u, v, r, L, h, o = {}) { for (const [a, s] of L) this.text(...this.pol(u, v, r, a), s, h, o); return this; }
  // round instrument: flange (side or [w, h], 0 = none) with screws, raised bezel ring, dial at the foot of it; draw(face, u, v, r) paints the dial
  gauge(u, v, r, { flange = 0, fr = 4, screws = true, ring = 3, h = 4.6, w0 = 0, up = 2.2, fill = '#08090a', body = '#15171a', hole = false, n = 36, draw } = {}) {
    if (flange) { const [W, H] = Array.isArray(flange) ? flange : [flange, flange]; this.plate(box(u, v, W, H, fr), w0 - 1, w0 + up, 0.8, body, { holes: hole ? [circle(u, v, r + 0.6, n).reverse()] : [] }); if (screws) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.screw(u + i * (W / 2 - 3.7), v + j * (H / 2 - 3.7), 1.8, w0 + up, 30 + 50 * i + 25 * j, '#33373a'); w0 += up; }
    this.paint(circle(u, v, r + ring, 40), body, { w: w0 + h }); this.paint(circle(u, v, r, 40), fill, { w: w0 - 1.5 }); const T = new THREE.Matrix4().makeTranslation(u, v, w0);
    this.put(move(lathe([[r + ring, -0.5], [r + ring, h - 0.9], [r + ring - 0.8, h], [r + 0.5, h], [r, h - 0.5], [r, hole ? -4 : 0]], n, 50), T)); draw?.(this, u, v, r); return this;
  }
  // hand of an instrument: L = length to the tip, tail behind the axis; interp [[value, degrees clockwise from the top] ...]
  needle(name, u, v, { L, tail = 0, w = 1.6, kind = 'spear', w0 = 1, th = 0.6, prop, interp, fill = 'white', hub = 2.4, hubc = 'black', recs = [] } = {}) {
    const b = w / 2, S = { spear: [[-b, -tail], [b, -tail], [b, L * 0.7], [0, L], [-b, L * 0.7]], bar: [[-b, -tail], [b, -tail], [b, L], [-b, L]], arrow: [[-b * 0.45, -tail], [b * 0.45, -tail], [b * 0.45, L * 0.62], [b * 1.5, L * 0.62], [0, L], [-b * 1.5, L * 0.62], [-b * 0.45, L * 0.62]], sword: [[-b * 0.5, -tail], [b * 0.5, -tail], [b * 0.5, L * 0.35], [b, L * 0.8], [0, L], [-b, L * 0.8], [-b * 0.5, L * 0.35]] }[kind];
    const g = { P: [], N: [], U: [] }, T = new THREE.Matrix4().makeTranslation(u, v, 0); this.put(move(solid(S, null, w0, w0 + th, 0.15, 1), T), g, fill); if (hub) this.put(move(lathe([[hub, w0], [hub, w0 + th + 0.7], [hub * 0.8, w0 + th + 1], [0, w0 + th + 1]], 14), T), g, hubc);
    this.kit.part(`h_${name}`, g, [...(prop ? [{ t: 'rotate', p: prop, interp: interp.map(([x, a]) => [x, -a]), c: this.at(u, v, 0), a: this.n }] : []), ...recs]); return this;
  }
  // flat piece with a picture of its own (sheet): w x h around (u, v)
  quad(u, v, w, h, w0, X, x0 = 0, y0 = 0, xw = X.W, yh = X.H) { const S = this.kit.size, p = [[u - w / 2, v - h / 2], [u + w / 2, v - h / 2], [u + w / 2, v + h / 2], [u - w / 2, v + h / 2]].map(([a, b]) => this.at(a, b, w0)), t = [[x0, y0 + yh], [x0 + xw, y0 + yh], [x0 + xw, y0], [x0, y0]].map(([a, b]) => [(X.rx + a) / S, (X.ry + b) / S]), I = [0, 1, 2, 0, 2, 3]; return { P: I.map((i) => p[i]), N: I.map(() => this.n), U: I.map((i) => t[i]) }; }
  // number drum behind a window of the size of one digit; prop holds the digit (0 .. 10, in between while it rolls), fixed: never moves
  drum(name, u, v, X, { prop = null, fixed = 0, h = X.h, w = X.w, w0 = 0.25 } = {}) { const g = this.quad(u, v, w, h, w0, X.s, (X.w - w) / 2, X.h * 1.5 - h / 2 + (prop ? 0 : fixed * X.h), w, h); if (!prop) { this.kit.add(g, null); return this; } this.kit.part(`d_${name}`, g, [{ t: 'textranslate', p: prop, f: X.h / this.kit.size, a: [0, -1] }]); return this; }
  // disc with a picture of its own that turns (compass card)
  card(name, u, v, r, X, fg, { w0 = 0.6, n = 48 } = {}) { const S = this.kit.size, k = X.W / 2 / r, g = { P: [], N: [], U: [] }, q = (i) => { const a = (i / n) * 2 * Math.PI, x = Math.cos(a) * r, y = Math.sin(a) * r; return [this.at(u + x, v + y, w0), [(X.rx + X.W / 2 + x * k) / S, (X.ry + X.H / 2 - y * k) / S]]; }, c = [this.at(u, v, w0), [(X.rx + X.W / 2) / S, (X.ry + X.H / 2) / S]]; for (let i = 0; i < n; i++) for (const [p, t] of [c, q(i), q(i + 1)]) { g.P.push(p); g.N.push(this.n); g.U.push(t); } this.kit.part(name, g, fg); return this; }
  // attitude ball: picture = whole sphere (longitude x latitude), middle of the ball at depth w0; turns with pitch, then roll
  ball(name, u, v, r, X, { w0 = -r * 0.8, pitch, roll, n = 28, m = 20 } = {}) {
    const S = this.kit.size, g = { P: [], N: [], U: [] }, q = (i, j) => { const l = (i / n) * 2 * Math.PI - Math.PI, f = (j / m) * Math.PI - Math.PI / 2, d = [Math.sin(l) * Math.cos(f), Math.sin(f), Math.cos(l) * Math.cos(f)]; return { p: this.at(u + d[0] * r, v + d[1] * r, w0 + d[2] * r), n: nrm([0, 1, 2].map((k) => this.uAx[k] * d[0] + this.vAx[k] * d[1] + this.n[k] * d[2])), t: [(X.rx + 0.4 + (i / n) * (X.W - 0.8)) / S, (X.ry + 0.4 + (1 - j / m) * (X.H - 0.8)) / S] }; };
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = q(i, j), b = q(i + 1, j), c = q(i + 1, j + 1), d = q(i, j + 1); for (const t of j === 0 ? [[a, c, d]] : j === m - 1 ? [[a, b, c]] : [[a, b, c], [a, c, d]]) for (const x of t) { g.P.push(x.p); g.N.push(x.n); g.U.push(x.t); } } const c = this.at(u, v, w0); this.kit.part(name, g, [{ t: 'rotate', p: pitch, f: 1, c, a: this.uAx }, { t: 'rotate', p: roll, f: 1, c, a: this.n }]); return this;
  }
  // ------------------------------------------------------------------------------------------------ lamps and switches
  // several lines of text in a field
  lines(u, v, L, h, o = {}) { L = [].concat(L); const k = h * 1.36; L.forEach((s, i) => s && this.text(u, v + ((L.length - 1) / 2 - i) * k, s, h, o)); return this; }
  // caption light: dark cap, bright picture over it while <id>/lamp/<name> is 1. ink null: the letters shine on black, else dark letters on a bright field. key: can be pressed (<id>/k/<name>)
  light(name, u, v, w, h, L, { on = '#ffb52e', ink = null, off = '#4a4c48', cap = '#0c0d0e', size = 2.2, w0 = 0, up = 2.2, rim = 1.1, sx = 0.92, key = false, split = 0 } = {}) {
    if (rim) this.plate(box(u, v, w + rim * 2, h + rim * 2, 0.8, 2), w0 - 0.5, w0 + up, 0.5, '#1b1d1f', { seg: 1 }); const top = w0 + up + (rim ? 0.5 : 0); this.paint(box(u, v, w, h, 0.4, 1), cap, { w: top }); this.lines(u, v, L, size, { fill: off, sx }); if (split) this.line(u - w / 2, v, u + w / 2, v, 0.35, '#2a2c2e');
    const g = { P: [], N: [], U: [] }; this.put(solid(box(u, v, w, h, 0.4, 1), null, top - 1, top, 0.3, 1), g); const p = `${this.kit.id}/k/${name}`, act = key ? [{ t: 'translate', p, f: -0.0008, a: this.n }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-assign', p, v: 1 }] }] }] : []; if (key) this.kit.part(`k_${name}`, g, act); else this.kit.add(g, null);
    const X = this.kit.sheet(w, h, ink ? on : '#0a0a08'); X.lines(w / 2, h / 2, L, size, { fill: ink || on, sx }); if (split) X.line(0, h / 2, w, h / 2, 0.35, ink || '#2a2c2e'); this.kit.part(`l_${name}`, this.quad(u, v, w - 0.3, h - 0.3, top + 0.12, X, 0.15, 0.15, w - 0.3, h - 0.3), [{ t: 'select', cond: { t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: `${this.kit.id}/lamp/${name}` }, { t: 'value', v: 1 }] }] } }, { t: 'material', cond: { t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: `${this.kit.id}/lamp/${name}` }, { t: 'value', v: 1 }] }] }, em: [1, 1, 1] }, ...(key ? [act[0]] : [])]); return this;
  }
  // selector with a bar handle: ang = positions in degrees clockwise from the top, text = legends beside them
  rotary(name, u, v, r, { ang = [-60, 0, 60], text = [], tr = r + 6, size = 2.4, h = 13, prop, w0 = 0, fill = '#16181a', mark = '#e8ece8', ink = '#e8ece8', ticks = true, bar = 0.36, barFill = '#1d2022' } = {}) {
    if (ticks) for (const a of ang) this.tick(u, v, r + 1.2, r + 3, a, 0.4, ink); text.forEach((s, i) => { if (s === '' || s === undefined) return; const a = ang[i], [x, y] = this.pol(u, v, tr, a), al = Math.sin(a * RAD) > 0.35 ? 'start' : Math.sin(a * RAD) < -0.35 ? 'end' : 'middle'; this.lines(x - (al === 'start' ? 1.6 : al === 'end' ? -1.6 : 0), y, s, size, { al, fill: ink }); });
    this.paint(circle(u, v, r + 0.7), '#000000', { op: 0.55, w: w0 }); this.paint(circle(u, v, r), fill, { w: w0 + 3 }); this.paint(box(u, v, r * bar * 2, r * 1.94, r * bar * 0.7, 3), barFill, { w: w0 + h }); this.line(u, v + r * 0.2, u, v + r * 0.93, Math.max(0.8, r * 0.12), mark); const g = { P: [], N: [], U: [] };
    this.put(solid(circle(u, v, r, 24), null, w0 - 0.4, w0 + 4, 0.8, 2), g); this.put(solid(box(u, v, r * bar * 2, r * 1.94, r * bar * 0.7, 3), null, w0 + 3, w0 + h, 1, 2), g); const p = prop || `${this.kit.id}/n/${name}`; this.kit.part(`r_${name}`, g, [{ t: 'knob', p, interp: ang.map((a, i) => [i, -a]), c: this.at(u, v, 0), a: this.n, act: [{ btn: '0', b: [{ cmd: 'property-adjust', p, f: 1, min: 0, max: ang.length - 1 }] }] }]); return this;
  }
  // toggle under a hinged cover (<id>/g/<name> = 1: open); hinge at the upper end
  guard(name, u, v, { w = 15, h = 31, w0 = 0, fill = '#a01c14', L = [], ink = '#f0f0ea', size = 2, ...sw } = {}) {
    this.plate(box(u, v, w + 2.4, h + 2.4, 1.5, 2), w0 - 0.5, w0 + 1.4, 0.5, '#24272a', { seg: 1 }); this.toggle(name, u, v - h * 0.16, { r: 0.8, len: 13, w0: w0 + 1.2, ...sw }); const X = this.kit.sheet(w, h, fill); X.lines(w / 2, h * 0.42, L, size, { fill: ink }); X.paint(box(w / 2, h / 2, w - 2.4, h - 2.4, 1.6), null, { stroke: '#000000', sw: 0.35, op: 0 });
    const g = { P: [], N: [], U: [] }, S = this.kit.size, b = solid(rounded([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], 2.4, 3), null, w0 + 1.8, w0 + 15.5, 1.8, 2), T = new THREE.Matrix4().makeTranslation(u, v, 0); b.U = b.P.map(([x, y]) => [(X.rx + w / 2 + Math.max(-w / 2 + 0.3, Math.min(w / 2 - 0.3, x))) / S, (X.ry + h / 2 - Math.max(-h / 2 + 0.3, Math.min(h / 2 - 0.3, y))) / S]); this.kit.add(move(move(b, T), this.M), null, g);
    const k = this.quad(u, v, w - 1, h - 1, w0 + 2.2, X, 1, 1, 2, 2); [k.P, k.N, k.U] = [k.P, k.N, k.U].map((q) => [q[0], q[2], q[1], q[3], q[5], q[4]]); k.N = k.N.map((n) => n.map((x) => -x)); this.kit.add(k, null, g); // underside
    const p = `${this.kit.id}/g/${name}`; this.kit.part(`g_${name}`, g, [{ t: 'rotate', p, interp: [[0, 0], [1, 108]], c: this.at(u, v + h / 2, w0 + 4), a: this.uAx.map((x) => -x) }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-toggle', p }] }] }]); return this;
  }
  // thumbwheel: digit in a dark window with a small wheel edge above and below; the digit is a property of its own
  thumb(name, u, v, X, { w = 6.4, h = 15, w0 = 0, act = true, prop } = {}) {
    this.plate(box(u, v, w, h, 0.8, 1), w0 - 0.5, w0 + 1, 0.4, '#1b1d1f', { seg: 1 }); this.paint(box(u, v, w - 1.4, X.h * 0.92), '#050606', { w: w0 }); for (const s of [-1, 1]) { const y = v + s * (h / 2 - 2.2); this.plate(box(u, y, w - 2, 2.8, 0.6, 1), w0 + 0.5, w0 + 2, 0.4, '#2b2e31', { seg: 1 }); for (let i = -1; i <= 1; i++) this.line(u - w / 2 + 1.2, y + i * 0.8, u + w / 2 - 1.2, y + i * 0.8, 0.25, '#0c0d0e'); }
    const p = prop || `${this.kit.id}/t/${name}`, g = this.quad(u, v, X.w * 0.94, X.h * 0.9, w0 + 1.15, X.s, X.w * 0.03, X.h * 1.05, X.w * 0.94, X.h * 0.9); this.kit.part(`w_${name}`, g, [{ t: 'textranslate', p, f: X.h / this.kit.size, a: [0, -1] }, ...(act ? [{ t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-adjust', p, f: 1, min: 0, max: 10, wrap: true }] }] }] : [])]); return this;
  }
  // push-pull circuit breaker: black button with a white collar and its rating
  breaker(u, v, s = '', { r = 3, w0 = 0, on = true } = {}) { this.paint(circle(u, v, r + 1.6, 6), '#3a3e42', { w: w0 + 1.6 }); this.put(solid(circle(u, v, r + 1.6, 6), null, w0 - 0.3, w0 + 1.6, 0.4, 1)); this.paint(circle(u, v, r, 16), '#0c0d0e', { w: w0 + 5 }); if (s) this.text(u, v, s, r * 0.75, { fill: '#e8ece8' }); this.put(solid(circle(u, v, r, this.kit.lite ? 9 : 14), null, w0 + 1, w0 + (on ? 4.6 : 8), 0.6, 1)); return this; }
  // quarter-turn fastener of a console panel
  dzus(u, v, w0 = 0, a = 45, r = 3) { this.paint(circle(u, v, r + 0.8), '#000000', { op: 0.5, w: w0 }); return this.screw(u, v, r, w0, a, '#565c60'); }
  // console panel with cut-out corners and a fastener in each: field (x0, y0) .. (x0 + w, y0 + h), top at height t; body colour, name written along the left edge
  board(x0, y0, w, h, { t = 3.2, fill = '#17191b', nw = 9, nh = 12, title = '', side = '', size = 3, ink = '#e8ece8', holes = [], a = 0, w0 = 0 } = {}) {
    const N = (sx, sy) => [sx > 0 ? x0 + w : x0, sy > 0 ? y0 + h : y0], P = []; if (nw) { P.push([x0 + nw, y0], [x0 + w - nw, y0], [x0 + w - nw, y0 + nh], [x0 + w, y0 + nh], [x0 + w, y0 + h - nh], [x0 + w - nw, y0 + h - nh], [x0 + w - nw, y0 + h], [x0 + nw, y0 + h], [x0 + nw, y0 + h - nh], [x0, y0 + h - nh], [x0, y0 + nh], [x0 + nw, y0 + nh]); } else P.push(...box(x0 + w / 2, y0 + h / 2, w, h)); const Q = nw ? rounded(P, [1.5, 1.5, 4, 1, 1, 4, 1.5, 1.5, 4, 1, 1, 4], 3) : P;
    this.paint(box(x0 + w / 2, y0 + h / 2, w, h), '#0c0d0e', { w: w0 }); this.plate(Q, w0 - 0.5, w0 + t, 0.7, fill, { holes }); if (nw) for (const [sx, sy, r] of [[-1, -1, 20], [1, -1, 70], [1, 1, -25], [-1, 1, 110]]) { const [cx, cy] = N(sx, sy); this.dzus(cx - sx * nw * 0.46, cy - sy * nh * 0.5, w0 + 0.6, r + a, 2.7); } if (title) this.text(x0 + w / 2, y0 + h - 6, title, size, { fill: ink, ls: 0.3 }); if (side) [...side].forEach((c, i, L) => this.text(x0 + 4.6, y0 + h / 2 + ((L.length - 1) / 2 - i) * size * 1.5, c, size, { fill: ink })); return this;
  }
  // bracket line over a group of switches with its name in the middle
  group(u0, u1, v, s, h = 2.6, drop = 4, ink = '#e8ece8') { const m = (u0 + u1) / 2, k = s ? s.length * h * 0.36 + 1.6 : 0; this.line(u0, v, m - k, v, 0.4, ink); this.line(m + k, v, u1, v, 0.4, ink); if (drop) { this.line(u0, v, u0, v - drop, 0.4, ink); this.line(u1, v, u1, v - drop, 0.4, ink); } if (s) this.text(m, v, s, h, { fill: ink }); return this; }
}

// ---------------------------------------------------------------------------------------------------- free forms
// smooth line through points
export function curve(Q, seg = 6) { const o = [], n = Q.length; for (let i = 0; i + 1 < n; i++) { const a = Q[Math.max(0, i - 1)], b = Q[i], c = Q[i + 1], d = Q[Math.min(n - 1, i + 2)]; for (let k = 0; k < seg; k++) { const t = k / seg, t2 = t * t, t3 = t2 * t; o.push([0, 1, 2].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3))); } } o.push(Q[n - 1].slice()); return o; }
// pipe along a line (metres); r: radius or (length along it, index) -> radius; S: [length, 0..1 round it] of every point for a picture
export function tube(Q, r, n = 10, { flat = 1, up = [0, 1, 0], crease = 60 } = {}) {
  const R = typeof r === 'function' ? r : () => r, rows = [], L = [0]; for (let i = 1; i < Q.length; i++) L.push(L[i - 1] + Math.hypot(...sub(Q[i], Q[i - 1]))); let x = null;
  for (let i = 0; i < Q.length; i++) { const t = nrm(sub(Q[Math.min(Q.length - 1, i + 1)], Q[Math.max(0, i - 1)])); if (!x) x = nrm(cross(Math.abs(t[0] * up[0] + t[1] * up[1] + t[2] * up[2]) > 0.95 ? [1, 0, 0] : up, t)); const d = x[0] * t[0] + x[1] * t[1] + x[2] * t[2]; x = nrm([0, 1, 2].map((k) => x[k] - d * t[k])); const y = cross(t, x), q = R(L[i], i); rows.push(Array.from({ length: n + 1 }, (_, k) => { const a = (k / n) * 2 * Math.PI; return { p: [0, 1, 2].map((j) => Q[i][j] + (x[j] * Math.cos(a) + y[j] * Math.sin(a) * flat) * q), s: [L[i], k / n] }; })); }
  const T = [], S = []; for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < n; k++) { const a = rows[i][k], b = rows[i][k + 1], c = rows[i + 1][k + 1], d = rows[i + 1][k]; for (const v of [[a, b, c], [a, c, d]]) { const m = cross(sub(v[1].p, v[0].p), sub(v[2].p, v[0].p)), l = Math.hypot(...m); if (l < 1e-14) continue; T.push({ v: v.map((q) => q.p), m: nrm(m), l }); S.push(...v.map((q) => q.s)); } }
  const o = smooth(T, crease, 1e5); o.S = S; return o;
}
// plane polygon in space (metres), both sides if two = true
export function sheetOf(P, two = false) { const T = THREE.ShapeUtils.triangulateShape(flat2(P), []), n = norm3(P), o = { P: [], N: [] }; for (const f of T) { const v = f.map((i) => P[i]), m = cross(sub(v[1], v[0]), sub(v[2], v[0])), w = m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0 ? [v[0], v[2], v[1]] : v; o.P.push(...w); o.N.push(n, n, n); if (two) { o.P.push(w[0], w[2], w[1]); const k = n.map((x) => -x); o.N.push(k, k, k); } } return o; }
const norm3 = (P) => { const s = [0, 0, 0]; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s[0] += (a[1] - b[1]) * (a[2] + b[2]); s[1] += (a[2] - b[2]) * (a[0] + b[0]); s[2] += (a[0] - b[0]) * (a[1] + b[1]); } return nrm(s); };
const flat2 = (P) => { const n = norm3(P), a = nrm(sub(P[1], P[0])), b = cross(n, a); return P.map((p) => new THREE.Vector2(p[0] * a[0] + p[1] * a[1] + p[2] * a[2], p[0] * b[0] + p[1] * b[1] + p[2] * b[2])); };
// plate of any flat polygon with thickness th behind it (metres): front, back and edges
export function slab(P, th, bev = 0) { const n = norm3(P), B = P.map((p) => p.map((x, k) => x - n[k] * th)), T = []; const f = sheetOf(P), b = sheetOf([...B].reverse()); for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; for (const v of [[P[i], B[i], B[j]], [P[i], B[j], P[j]]]) { const m = cross(sub(v[1], v[0]), sub(v[2], v[0])), l = Math.hypot(...m); if (l > 1e-14) T.push({ v, m: nrm(m), l }); } } const e = smooth(T, 25, 1e5); void bev; return { P: [...f.P, ...b.P, ...e.P], N: [...f.N, ...b.N, ...e.N] }; }

// ---------------------------------------------------------------------------------------------------- picture: colours x contact shadow x worn edges x a little dirt
// lift: [[in, out] ...] 0..255, tone curve over the drawn colours (raises blacks that are too deep for matt paint)
// lit: the lettering is marked in the alpha of the picture, 255 = none .. 128 = letter (fgrig.js, userData.glowMask); lit = names of plain colours that shine too
export async function draw(kit, sharp, { bg = '#3c4a52', lift = null, lit = null } = {}) {
  const LUT = lift && Uint8Array.from({ length: 256 }, (_, v) => { let i = 0; while (i + 2 < lift.length && v > lift[i + 1][0]) i++; const [a, b] = lift[i], [c, d] = lift[i + 1]; return Math.max(0, Math.min(255, Math.round(b + ((d - b) * (v - a)) / (c - a)))); });
  const Z = kit.size, S = (L, bg, px) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${Z} ${Z}"><rect width="${Z}" height="${Z}" fill="${bg}"/>${L.join('')}</svg>`), n = ATLAS, h = n / 2;
  const col = await sharp(S(kit.svg, bg, n), { limitInputPixels: false, unlimited: true }).removeAlpha().raw().toBuffer(), H0 = await sharp(S(kit.hgt, '#404040', h), { unlimited: true }).removeAlpha().greyscale().raw().toBuffer(), blur = (s) => sharp(H0, { raw: { width: h, height: h, channels: 1 } }).blur(s).raw().toBuffer(), [b1, b2, b0] = await Promise.all([blur(2.6), blur(9), blur(0.9)]);
  const M = lit && lettering(col, n); if (M) for (const k of lit) { const [x, y] = kit.patches[k].map((v) => Math.round((v - 3) * kit.px)), w = Math.round(58 * kit.px); for (let j = y; j < y + w; j++) M.fill(150, j * n + x, j * n + x + w); }
  if (LUT) for (let i = 0; i < col.length; i++) col[i] = LUT[col[i]];
  // soft noise in three sizes (worn, slightly dirty paint)
  const noise = async (k, seed) => { let s = seed; const r = Buffer.alloc(k * k); for (let i = 0; i < k * k; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; r[i] = (s >> 12) & 255; } return sharp(r, { raw: { width: k, height: k, channels: 1 } }).blur(1).resize(h, h, { kernel: 'cubic' }).raw().toBuffer(); }, [n1, n2, n3] = await Promise.all([noise(26, 7), noise(130, 11), noise(700, 5)]), one = (b, i) => b[b.length === h * h ? i : i * 3];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y >> 1) * h + (x >> 1), q = one(H0, i), d1 = one(b1, i) - q, d2 = one(b2, i) - q, d0 = q - one(b0, i), k = (1 - Math.min(0.5, Math.max(0, d1) * 0.021) - Math.min(0.3, Math.max(0, d2) * 0.009)) * (0.94 + 0.05 * (one(n1, i) / 128) + 0.02 * (one(n2, i) / 128) - 0.01) * (0.975 + 0.025 * (one(n3, i) / 128)), e = Math.max(0, Math.min(16, (d0 - 5) * 0.9)), o = (y * n + x) * 3; for (let c = 0; c < 3; c++) col[o + c] = Math.max(0, Math.min(255, col[o + c] * k + e)); }
  if (!M) return sharp(col, { raw: { width: n, height: n, channels: 3 } });
  const all = Buffer.alloc(n * n * 4); for (let i = 0; i < n * n; i++) { all[i * 4] = col[i * 3]; all[i * 4 + 1] = col[i * 3 + 1]; all[i * 4 + 2] = col[i * 3 + 2]; all[i * 4 + 3] = 255 - (M[i] >> 1); }
  return sharp(all, { raw: { width: n, height: n, channels: 4 } });
}
// Thin light lines without a colour of their own = letters and scales, 0..255. What is wider than six points (white stripes, plain colours) does not count.
function lettering(col, n) {
  const m = new Uint8Array(n * n); for (let i = 0; i < n * n; i++) { const r = col[i * 3], g = col[i * 3 + 1], b = col[i * 3 + 2]; if (Math.max(r, g, b) - Math.min(r, g, b) > 34) continue; m[i] = Math.max(0, Math.min(255, ((0.2126 * r + 0.7152 * g + 0.0722 * b) - 80) * 2.3)); }
  const run = (a, k, pick) => { const o = new Uint8Array(n * n), q = new Uint8Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = a[y * n + x]; for (let d = -k; d <= k; d++) { const s = x + d; if (s >= 0 && s < n) v = pick(v, a[y * n + s]); } o[y * n + x] = v; } for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = o[y * n + x]; for (let d = -k; d <= k; d++) { const s = y + d; if (s >= 0 && s < n) v = pick(v, o[s * n + x]); } q[y * n + x] = v; } return q; }, less = (a, b) => (a < b ? a : b), more = (a, b) => (a > b ? a : b);
  const wide = run(run(m, 3, less), 5, more); for (let i = 0; i < n * n; i++) m[i] = Math.max(0, m[i] - Math.min(255, wide[i] * 1.6)); return m;
}

// ---------------------------------------------------------------------------------------------------- into a glTF document (nodes 'static' and 'animated' as ac2glb.mjs writes them)
export async function write(doc, kit, sharp, { name = kit.id + '_kit', inst = kit.id, rough = 0.6, bg, lift, lit } = {}) {
  const R = doc.getRoot(), buf = R.listBuffers()[0] || doc.createBuffer(), scene = R.listScenes()[0] || doc.createScene(), anim = R.listNodes().find((n) => n.getName() === 'animated') || (() => { const n = doc.createNode('animated'); scene.addChild(n); return n; })(), img = await draw(kit, sharp, { bg, lift, lit }), acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a);
  const mat = doc.createMaterial(name).setRoughnessFactor(rough).setMetallicFactor(0).setDoubleSided(false).setBaseColorTexture(doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(await img.webp({ quality: 93, alphaQuality: 100, smartSubsample: true }).toBuffer()))), blk = doc.createMaterial(kit.id + '_scr').setBaseColorFactor([0.01, 0.01, 0.012, 1]).setRoughnessFactor(0.2).setMetallicFactor(0);
  let tris = 0; const mesh = (g, m) => { const map = new Map(), P = [], N = [], U = [], I = []; for (let i = 0; i < g.P.length; i++) { const k = [...g.P[i].map((x) => Math.round(x * 1e6)), ...g.N[i].map((x) => Math.round(x * 500)), ...(g.U ? g.U[i].map((x) => Math.round(x * 2e4)) : [])].join(); let j = map.get(k); if (j === undefined) { j = map.size; map.set(k, j); P.push(...g.P[i]); N.push(...g.N[i]); if (g.U) U.push(...g.U[i]); } I.push(j); } tris += I.length / 3; const p = doc.createPrimitive().setMaterial(m).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')); if (g.U) p.setAttribute('TEXCOORD_0', acc(new Float32Array(U), 'VEC2')); return doc.createMesh().addPrimitive(p); };
  scene.addChild(doc.createNode(name).setMesh(mesh(kit.stat, mat))); for (const q of kit.parts) anim.addChild(doc.createNode(`${inst}|${q.obj}`).setExtras({ inst, obj: q.obj, fg: q.fg }).setMesh(mesh(q.g, mat)));
  for (const s of kit.screens) { const [a, b, c, d] = s.P; anim.addChild(doc.createNode(`${inst}|${s.obj}`).setExtras({ inst, obj: s.obj, fg: [{ t: 'keep' }] }).setMesh(mesh({ P: s.tri || [a, b, c, a, c, d], N: (s.tri || [1, 1, 1, 1, 1, 1]).map(() => s.n) }, blk))); }
  console.log(`${name}: ${tris} triangles, ${kit.parts.length} moving parts, ${kit.screens.length} screens`); return { mat, tris };
}
