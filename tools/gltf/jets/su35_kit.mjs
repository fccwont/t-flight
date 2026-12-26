// Small modelling kit for cockpit panels (su35_front.mjs): a panel is described once, in millimetres (u right, v up, w towards the
// pilot), and gives solid parts with rounded edges, a sharp picture (4096 px, 5 px/mm) with lettering, contact shadows and worn
// edges made from the heights of the same parts, and the animation records of its keys, knobs and switches.
import * as THREE from '../../../vendor/three/build/three.module.js';

export const ATLAS = 4096, PX = 5, SIZE = ATLAS / PX, RAD = Math.PI / 180; // SIZE: 819.2 mm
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
  constructor() { this.svg = []; this.hgt = []; this.stat = { P: [], N: [], U: [] }; this.parts = []; this.screens = []; this.patches = {}; this._px = 4; this._py = SIZE - 64; }
  // plain colours: a square of 56 mm with a little life in it; uv(name) -> function(point in metres) for parts that are not on a panel
  patch(name, color) { const x = this._px, y = this._py; this._px += 60; if (this._px + 58 > SIZE) { this._px = 4; this._py -= 60; } this.patches[name] = [x + 3, y + 3]; this.svg.push(`<rect x="${x}" y="${y}" width="58" height="58" fill="${color}"/>`); this.hgt.push(`<rect x="${x}" y="${y}" width="58" height="58" fill="#404040"/>`); return this; }
  uv(name, k = 40) { const [x, y] = this.patches[name], L = 50, tri = (t) => Math.abs((((t % (2 * L)) + 2 * L) % (2 * L)) - L); return (p) => [(x + 1 + tri(p[0] * k * 1.3 + p[2] * k * 0.7)) / SIZE, (y + 1 + tri(p[1] * k * 1.1 + p[2] * k * 0.4)) / SIZE]; }
  add(g, uvf, to = this.stat) { for (let i = 0; i < g.P.length; i++) { to.P.push(g.P[i]); to.N.push(g.N[i]); to.U.push(g.U ? g.U[i] : uvf(g.P[i])); } return to; }
  face(name, W, H, rx, ry, M) { return new Face(this, name, W, H, rx, ry, M); }
  // moving or clickable part: g in metres
  part(obj, g, fg) { this.parts.push({ obj, g, fg }); }
}

export class Face {
  // origin o (metres) = middle of the panel, tilt: degrees, upper edge leans away; yaw: turned towards the left (+)
  constructor(kit, name, W, H, rx, ry, { o, tilt = 0, yaw = 0, roll = 0, k = 1 }) { // k: scale (drawn smaller than it is, to save room in the picture)
    Object.assign(this, { kit, name, W, H, rx, ry }); this.M = new THREE.Matrix4().makeTranslation(...o).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-tilt * RAD, yaw * RAD, roll * RAD, 'YXZ'))).multiply(new THREE.Matrix4().makeScale(0.001 * k, 0.001 * k, 0.001 * k)).multiply(new THREE.Matrix4().makeTranslation(-W / 2, -H / 2, 0));
    const e = this.M.elements; this.n = nrm([e[8], e[9], e[10]]); this.uAx = nrm([e[0], e[1], e[2]]); this.vAx = nrm([e[4], e[5], e[6]]);
  }
  at(u, v, w = 0) { return new THREE.Vector3(u, v, w).applyMatrix4(this.M).toArray(); }
  _g(s) { this.kit.svg.push(`<g transform="translate(${f2(this.rx)},${f2(this.ry)})">${s}</g>`); return this; }
  _h(s) { this.kit.hgt.push(`<g transform="translate(${f2(this.rx)},${f2(this.ry)})">${s}</g>`); return this; }
  poly(P) { return P.map(([u, v], i) => `${i ? 'L' : 'M'}${f2(u)} ${f2(this.H - v)}`).join('') + 'Z'; }
  // colour under / on a part; height w (mm) for contact shadows and worn edges
  paint(P, fill, { holes = [], w = null, stroke = null, sw = 0, op = 1 } = {}) { const d = [P, ...holes].map((q) => this.poly(q)).join(''); if (fill || stroke) this._g(`<path d="${d}" fill-rule="evenodd" fill="${fill || 'none'}" fill-opacity="${op}"${stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}/>`); if (w !== null) this._h(`<path d="${d}" fill-rule="evenodd" fill="rgb(${[w, w, w].map((x) => Math.max(0, Math.min(255, Math.round(64 + x * 9)))).join()})"/>`); return this; }
  uvAt = (p) => { const q = this._inv ||= this.M.clone().invert(), v = new THREE.Vector3(...p).applyMatrix4(q); return [(this.rx + Math.max(0.3, Math.min(this.W - 0.3, v.x))) / SIZE, (this.ry + Math.max(0.3, Math.min(this.H - 0.3, this.H - v.y))) / SIZE]; };
  put(g, to, patch) { return this.kit.add(move(g, this.M), patch ? this.kit.uv(patch) : this.uvAt, to); }
  // raised plate with colour
  plate(P, w0, w1, bev, fill, { holes = [], to, seg = 2, patch, shade = true } = {}) { if (fill) this.paint(P, fill, { holes, w: shade ? w1 : null }); return this.put(solid(P, holes, w0, w1, bev, seg), to, patch); }
  text(u, v, s, h, { fill = '#e8ece8', al = 'middle', rot = 0, weight = 400, ls = 0, op = 1, sx = 1 } = {}) { const fs = h / 0.71; this._g(`<text transform="translate(${f2(u)},${f2(this.H - v)}) rotate(${rot}) scale(${sx},1)" y="${f2(h / 2)}" font-family="${FONT}" font-size="${f2(fs)}" font-weight="${weight}" text-anchor="${al}" fill="${fill}" fill-opacity="${op}"${ls ? ` letter-spacing="${ls}"` : ''}>${esc(s)}</text>`); return this; }
  line(u0, v0, u1, v1, w = 0.5, stroke = '#e8ece8', cap = 'butt') { return this._g(`<line x1="${f2(u0)}" y1="${f2(this.H - v0)}" x2="${f2(u1)}" y2="${f2(this.H - v1)}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="${cap}"/>`); }
  // three-armed mark of the display keys; a: direction of the stem (degrees)
  wye(u, v, a, r = 3, w = 1, c = '#86efa8') { for (const d of [0, 122, -122]) { const t = (a + d) * RAD; this.line(u, v, u + Math.cos(t) * r, v + Math.sin(t) * r, w, c, 'round'); } return this; }
  // slotted fastener
  screw(u, v, r = 2.2, w = 0, slot = 35, fill = '#8d959a') { this.paint(circle(u, v, r + 0.9), '#000000', { op: 0.35 }).paint(circle(u, v, r), fill, { w: w + 0.6 }); const c = Math.cos(slot * RAD) * r * 0.86, s = Math.sin(slot * RAD) * r * 0.86; this.line(u - c, v - s, u + c, v + s, r * 0.32, '#14171a'); this.put(solid(circle(u, v, r, 14), null, w - 0.3, w + 0.8, 0.45, 1)); return this; }
  // key: cap with its own movement (1 mm), property su35/k/<name>. draw(face): lettering on the cap
  key(name, u, v, kw, kh, { w0 = 0, h = 2.2, r = 1.4, bev = 0.7, fill = '#141618', rim = '#050607', gap = 0.8, act = true, lamp = null, draw } = {}) {
    if (rim) this.paint(box(u, v, kw + gap * 2, kh + gap * 2, r + gap), rim, { w: w0 - 1.6 }); const P = box(u, v, kw, kh, r, 3); this.paint(P, fill, { w: w0 + h }); draw?.(this, u, v); const g = { P: [], N: [], U: [] }; this.put(solid(P, null, w0 - 1, w0 + h, bev, 2), g);
    const id = `k_${name}`, p = `su35/k/${name}`; this.kit.part(id, g, [...(lamp ? [{ t: 'material', cond: { t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: `su35/lamp/${lamp}` }, { t: 'value', v: 1 }] }] }, em: [1, 1, 1] }] : []), ...(act ? [{ t: 'translate', p, f: -0.0011, a: this.n }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-assign', p, v: 1 }] }] }] : lamp ? [] : [{ t: 'keep' }])]); return this;
  }
  // round ribbed knob with a pointer; steps: property-adjust between lo and hi, sweep in degrees
  knob(name, u, v, r, { h = 13, ribs = 20, w0 = 0, fill = '#17191b', lo = 0, hi = 1, step = 0.1, from = -140, to = 140, mark = '#e8ece8', prop, cap = 0.72 } = {}) {
    this.paint(circle(u, v, r + 1.2), '#000000', { op: 0.5, w: w0 - 0.5 }); this.paint(circle(u, v, r), fill, { w: w0 + h }); if (mark) this.line(u, v + r * 0.25, u, v + r * 0.96, Math.max(0.7, r * 0.12), mark); const g = { P: [], N: [], U: [] }; this.put(solid(circle(u, v, r + 0.6, 28), null, w0 - 0.3, w0 + 1.6, 0.5, 1), g); this.put(solid(ribbed(u, v, r, r * 0.085, ribs), null, w0 + 1.2, w0 + h, 0.9, 2, 30), g); if (cap) this.put(solid(circle(u, v, r * cap, 24), null, w0 + h - 0.4, w0 + h + 0.7, 0.5, 1), g);
    const p = prop || `su35/n/${name}`, c = this.at(u, v, 0); this.kit.part(`n_${name}`, g, [{ t: 'knob', p, interp: [[lo, -from], [hi, -to]], c, a: this.n, act: [{ btn: '0', b: [{ cmd: 'property-adjust', p, f: step, min: lo, max: hi }] }] }]); return this;
  }
  // toggle: nut on the panel, bat lever that turns about the u axis (vertical = true) or the v axis. pos: values from one end to the other, ang: degrees at each end
  toggle(name, u, v, { r = 1, tip = 'tip', pos = [0, 1], ang = 24, vertical = true, w0 = 0, prop, len = 17, big = 1 } = {}) {
    this.paint(circle(u, v, 6.6 * r), '#000000', { op: 0.4 }); this.paint(circle(u, v, 5.6 * r), '#7b8287', { w: w0 + 1 }); const T = new THREE.Matrix4().makeTranslation(u, v, w0), k = r * big; this.put(move(solid(box(0, 0, 10.4 * r, 10.4 * r, -3, 1), null, -0.2, 1.8 * r, 0.5, 1), T), undefined, 'steel'); this.put(move(lathe([[4.1 * r, 1.4], [4.1 * r, 5.2 * r], [3.4 * r, 5.8 * r], [0, 5.8 * r]], r < 0.8 ? 9 : 16), T), undefined, 'steel');
    const g = { P: [], N: [], U: [] }; this.put(move(lathe([[1.5 * k, 3], [1.35 * k, 6], [2.0 * k, len * r * 0.62], [2.05 * k, len * r * 0.66]], r < 0.8 ? 8 : 14, 50), T), g, 'steel'); this.put(move(lathe([[2.15 * k, len * r * 0.66], [2.65 * k, len * r * 0.9], [2.45 * k, len * r * 1.0], [1.5 * k, len * r * 1.06], [0, len * r * 1.08]], r < 0.8 ? 8 : 14, 60), T), g, tip);
    const p = prop || `su35/sw/${name}`, a = vertical ? this.uAx : this.vAx, s = vertical ? -1 : 1; this.kit.part(`t_${name}`, g, [{ t: 'rotate', p, interp: [[pos[0], -ang * s], [pos[pos.length - 1], ang * s]], c: this.at(u, v, w0 + 2.5), a }, { t: 'pick', act: [{ btn: '0', b: [pos.length > 2 ? { cmd: 'property-adjust', p, f: 1, min: pos[0], max: pos[pos.length - 1] } : { cmd: 'property-toggle', p }] }] }]); return this;
  }
  // window of a display: flat picture, drawn by the game
  screen(obj, u, v, w, h, w0) { this.kit.screens.push({ obj, P: [[u - w / 2, v - h / 2, w0], [u + w / 2, v - h / 2, w0], [u + w / 2, v + h / 2, w0], [u - w / 2, v + h / 2, w0]].map((p) => this.at(...p)), n: this.n }); return this; }
}

// ---------------------------------------------------------------------------------------------------- picture: colours x contact shadow x worn edges x a little dirt
export async function draw(kit, sharp) {
  const S = (L, bg, px) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>${L.join('')}</svg>`), n = ATLAS, h = n / 2;
  const col = await sharp(S(kit.svg, '#3c4a52', n), { limitInputPixels: false, unlimited: true }).removeAlpha().raw().toBuffer(), H0 = await sharp(S(kit.hgt, '#404040', h), { unlimited: true }).removeAlpha().greyscale().raw().toBuffer(), blur = (s) => sharp(H0, { raw: { width: h, height: h, channels: 1 } }).blur(s).raw().toBuffer(), [b1, b2, b0] = await Promise.all([blur(2.6), blur(9), blur(0.9)]);
  // soft noise in three sizes (worn, slightly dirty paint)
  const noise = async (k, seed) => { let s = seed; const r = Buffer.alloc(k * k); for (let i = 0; i < k * k; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; r[i] = (s >> 12) & 255; } return sharp(r, { raw: { width: k, height: k, channels: 1 } }).blur(1).resize(h, h, { kernel: 'cubic' }).raw().toBuffer(); }, [n1, n2, n3] = await Promise.all([noise(26, 7), noise(130, 11), noise(700, 5)]), one = (b, i) => b[b.length === h * h ? i : i * 3];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y >> 1) * h + (x >> 1), q = one(H0, i), d1 = one(b1, i) - q, d2 = one(b2, i) - q, d0 = q - one(b0, i), k = (1 - Math.min(0.5, Math.max(0, d1) * 0.021) - Math.min(0.3, Math.max(0, d2) * 0.009)) * (0.94 + 0.05 * (one(n1, i) / 128) + 0.02 * (one(n2, i) / 128) - 0.01) * (0.975 + 0.025 * (one(n3, i) / 128)), e = Math.max(0, Math.min(16, (d0 - 5) * 0.9)), o = (y * n + x) * 3; for (let c = 0; c < 3; c++) col[o + c] = Math.max(0, Math.min(255, col[o + c] * k + e)); }
  return sharp(col, { raw: { width: n, height: n, channels: 3 } });
}

// ---------------------------------------------------------------------------------------------------- into a glTF document (nodes 'static' and 'animated' as ac2glb.mjs writes them)
export async function write(doc, kit, sharp, { name = 'su35_front', inst = 'su35', rough = 0.6 } = {}) {
  const R = doc.getRoot(), buf = R.listBuffers()[0] || doc.createBuffer(), scene = R.listScenes()[0] || doc.createScene(), anim = R.listNodes().find((n) => n.getName() === 'animated') || (() => { const n = doc.createNode('animated'); scene.addChild(n); return n; })(), img = await draw(kit, sharp), acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a);
  const mat = doc.createMaterial(name).setRoughnessFactor(rough).setMetallicFactor(0).setDoubleSided(false).setBaseColorTexture(doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(await img.webp({ quality: 93, smartSubsample: true }).toBuffer()))), blk = doc.createMaterial('su35_scr').setBaseColorFactor([0.01, 0.01, 0.012, 1]).setRoughnessFactor(0.2).setMetallicFactor(0);
  let tris = 0; const mesh = (g, m) => { const map = new Map(), P = [], N = [], U = [], I = []; for (let i = 0; i < g.P.length; i++) { const k = [...g.P[i].map((x) => Math.round(x * 1e6)), ...g.N[i].map((x) => Math.round(x * 500)), ...(g.U ? g.U[i].map((x) => Math.round(x * 2e4)) : [])].join(); let j = map.get(k); if (j === undefined) { j = map.size; map.set(k, j); P.push(...g.P[i]); N.push(...g.N[i]); if (g.U) U.push(...g.U[i]); } I.push(j); } tris += I.length / 3; const p = doc.createPrimitive().setMaterial(m).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')); if (g.U) p.setAttribute('TEXCOORD_0', acc(new Float32Array(U), 'VEC2')); return doc.createMesh().addPrimitive(p); };
  scene.addChild(doc.createNode(name).setMesh(mesh(kit.stat, mat))); for (const q of kit.parts) anim.addChild(doc.createNode(`${inst}|${q.obj}`).setExtras({ inst, obj: q.obj, fg: q.fg }).setMesh(mesh(q.g, mat)));
  for (const s of kit.screens) { const [a, b, c, d] = s.P; anim.addChild(doc.createNode(`${inst}|${s.obj}`).setExtras({ inst, obj: s.obj, fg: [{ t: 'keep' }] }).setMesh(mesh({ P: s.tri || [a, b, c, a, c, d], N: (s.tri || [1, 1, 1, 1, 1, 1]).map(() => s.n) }, blk))); }
  console.log(`${name}: ${tris} triangles, ${kit.parts.length} moving parts, ${kit.screens.length} screens`); return { mat, tris };
}
