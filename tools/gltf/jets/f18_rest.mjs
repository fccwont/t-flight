// What the reference cockpit of the F/A-18C has no parts for: the hood over the front panel (up to the edge of the windscreen of the outside
// model), and the pieces that stand free in the office. Metres, model frame.
import fs from 'node:fs';
import { add, sub, dot, cross, nrm, len, box, solid, smooth, move, circle, part, geo, tris, pts, mean, spin, level, lever, cover, knob, press, origin, own, write3, RAD, PAINT, THREE } from './f18_kit.mjs';
import { curve, skin, tube, lathe, rounded, ribbed } from './kit.mjs';
import { frame, light, flat } from './f18_front.mjs';

const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
// n + 1 points at even distances along a line
const even = (Q, n) => { const L = [0]; for (let i = 1; i < Q.length; i++) L.push(L[i - 1] + len(sub(Q[i], Q[i - 1]))); const all = L[L.length - 1], o = []; let k = 0; for (let i = 0; i <= n; i++) { const s = (all * i) / n; while (k + 2 < Q.length && s > L[k + 1]) k++; o.push(mix(Q[k], Q[k + 1], Math.min(1, (s - L[k]) / (L[k + 1] - L[k] || 1)))); } return o; };
const both = (Q) => [...Q.slice(1).reverse().map(([x, y, z]) => [-x, y, z]), ...Q];

// ---------------------------------------------------------------------------------------------------- hood
// right half: its edge above the panels, and the lower edge of the windscreen (measured: CanopyFrameInside of the outside model)
const EDGE = [[0, 1.112, -4.2], [0.05, 1.112, -4.2], [0.1, 1.112, -4.2], [0.15, 1.111, -4.2], [0.185, 1.103, -4.2], [0.212, 1.09, -4.2], [0.238, 1.072, -4.2], [0.262, 1.053, -4.2], [0.287, 1.032, -4.2], [0.305, 1.012, -4.2], [0.317, 0.988, -4.2], [0.3225, 0.96, -4.2], [0.3225, 0.92, -4.2], [0.3225, 0.88, -4.2], [0.324, 0.848, -4.198], [0.333, 0.833, -4.19], [0.352, 0.828, -4.176], [0.392, 0.827, -4.15]];
const FOOT = [[0, 0.848, -5.196], [0.05, 0.846, -5.19], [0.099, 0.839, -5.177], [0.152, 0.838, -5.125], [0.184, 0.838, -5.06], [0.216, 0.84, -4.992], [0.252, 0.842, -4.87], [0.287, 0.846, -4.746], [0.317, 0.852, -4.618], [0.347, 0.86, -4.455], [0.374, 0.862, -4.29], [0.389, 0.83, -4.24]];
export function hoodRows(n = 56, m = 9, inner = false) {
  const a = even(both(curve(EDGE, 4)), n), b = even(both(curve(FOOT, 4)), n), rows = [];
  // direction away from the panel, square to the edge
  const N = a.map((p, i) => { const t = sub(a[Math.min(n, i + 1)], a[Math.max(0, i - 1)]); return nrm([-t[1], t[0], 0]); });
  // the edge is rolled in: a finger's breadth below, then round to the top
  for (const [back, down] of inner ? [[0.01, -0.014]] : [[0.01, -0.014], [0.002, -0.011], [-0.001, -0.005], [0.003, 0]]) rows.push(a.map((p, i) => [p[0] + N[i][0] * down, p[1] + N[i][1] * down, p[2] - back]));
  for (let j = 1; j <= m; j++) { const s = j / m; rows.push(a.map((p, i) => { const q = b[i], c = [p[0] * 0.72 + q[0] * 0.28, p[1] * 0.93 + q[1] * 0.07, p[2] * 0.52 + q[2] * 0.48], d = inner ? -0.005 : 0; return [0, 1, 2].map((k) => (1 - s) * (1 - s) * p[k] + 2 * s * (1 - s) * c[k] + s * s * q[k] + N[i][k] * d); })); }
  return rows;
}
function hood(K) {
  K.add(skin(hoodRows(), 60), K.uv('pad')); K.add(skin(hoodRows(56, 5, true), 60, true), K.uv('pad'));
  // bracket of the approach lights
  K.add(tube([[-0.1335, 1.1335, -4.158], [-0.1335, 1.121, -4.17], [-0.1335, 1.108, -4.198], [-0.1335, 1.1, -4.226]], 0.0042, 8), K.uv('dark'));
}

// ---------------------------------------------------------------------------------------------------- pieces from single files (f18_free.mjs)
const FREE = JSON.parse(fs.readFileSync('_dbg/f18/oh/free.json', 'utf8')), FB = fs.readFileSync('_dbg/f18/oh/free.bin');
// its triangles, every point placed by put
function free(name, put) {
  const p = FREE.find((x) => x.name === name), cut = (o, n) => FB.buffer.slice(FB.byteOffset + o, FB.byteOffset + o + n), P = new Float32Array(cut(p.p, p.n * 12)), I = new Uint32Array(cut(p.x, p.t * 12)), T = [];
  for (let t = 0; t < I.length; t += 3) { const v = [0, 1, 2].map((k) => put(P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2])), m = cross(sub(v[1], v[0]), sub(v[2], v[0])), l = len(m); if (l > 1e-13) T.push({ v, m: m.map((x) => x / l), l }); } return T;
}
// where the line from o along d meets the triangles first: [place, direction away from the surface]
function meet(T, o, d) { let best = 1e9, r = null; for (const { v: [a, b, c], m } of T) { const k = dot(m, d); if (k >= -1e-6) continue; const s = dot(sub(a, o), m) / k; if (s < 0 || s >= best) continue; const p = add(o, d, s), i = (x, y) => dot(cross(sub(y, x), sub(p, x)), m) >= -1e-9; if (i(a, b) && i(b, c) && i(c, a)) { best = s; r = [p, m]; } } return r; }
// a small part (axis w, millimetres) standing on a surface; up: direction of its v
const stand = (g, [p, n], up = [0, 1, 0]) => { const u = nrm(cross(up, n)), v = cross(n, u); return move(g, new THREE.Matrix4().makeBasis(new THREE.Vector3(...u), new THREE.Vector3(...v), new THREE.Vector3(...n)).scale(new THREE.Vector3(0.001, 0.001, 0.001)).setPosition(...p)); };
const button = (r, h, dip = 0.6) => lathe([[r + 1.6, -2], [r + 1.6, 0.8], [r + 0.8, 1.2], [r, 1.2], [r, h - 0.7], [r - 0.7, h], [0, h - dip]], 18);
const hat = (r, h) => { const g = solid(ribbed(0, 0, r, 1.1, 8), null, h - 4, h, 0.7, 2), f = lathe([[r + 2, -3], [r + 1.6, 0.6], [r * 0.6, 1.4], [r * 0.55, h - 3]], 16); return { P: [...f.P, ...g.P], N: [...f.N, ...g.N] }; };

// throttles: each turns round a point below the console; f18/i/thr_l and thr_r: -0.15 = cut off, 0 = idle, 1 = full reheat
function throttles(K) {
  const u = nrm([0.98472, -0.17413, 0]), n = nrm([0.17403, 0.98415, 0.03401]), v = cross(n, u), O = [-0.3, 0.57, -3.93], at = (a, b, w) => add(add(add(O, u, a / 1000), v, b / 1000), n, w / 1000), X = [20.3, -40.9], TU = -17.7, TV = 12, TW = 26, PIV = -244;
  // cover of the quadrant with its two slots, dark lips along them
  const f = frame(K, 'quad', 82, 229.6, at(-51.2, -116.5, -25.9), u, v), mid = [X[0] + 51.2, X[1] + 51.2]; f.put(solid(box(41, 114.8, 82, 229.6, 2, 2), null, -3, 0, 0.5, 1), undefined, 'panel');
  for (const x of mid) { f.put(solid(box(x, 114, 13, 212, 6.4, 5), null, -1, 0.15, 0, 1), undefined, 'pad'); f.put(solid(box(x, 114, 18, 217, 8.9, 5), [box(x, 114, 12.4, 211.4, 6.1, 5).reverse()], 0, 1.6, 0.5, 1), undefined, 'dark'); }
  for (const [a, b] of [[4.4, 6], [77.6, 6], [4.4, 223], [77.6, 223], [36, 6], [36, 223]]) f.put(move(lathe([[2.6, 0], [2.6, 0.9], [2.1, 1.3], [0, 1.4]], 12), new THREE.Matrix4().makeTranslation(a, b, 0)), undefined, 'screw');
  { const g = lathe([[8.5, 0], [8.5, 2], [6.8, 2.6], [6.8, 11], [5.8, 12], [0, 12.2]], 20); f.put(move(g, new THREE.Matrix4().makeTranslation(36.5, 196, 0)), undefined, 'rubber'); }
  for (const [name, i, s] of [['gripR', 0, 'r'], ['gripL', 1, 'l']]) {
    const g = { P: [], N: [], U: [] }, put = (x, y, z) => at(x * 1000 + TU, -z * 1000 + TV, y * 1000 + TW), T = free(name, put), arm = frame(K, `arm_${s}`, 1, 1, at(X[i], 0, 0), u, v), b = i ? -8 : 4; K.add(smooth(T, 35, 1e5), K.uv('rubber'), g);
    arm.put(solid(rounded([[-4, b - 9.5], [4, b - 9.5], [4, b + 9.5], [-4, b + 9.5]], 1.2, 2), null, -80, 17, 0, 1), g, 'dark');
    if (!i) { // thumb switches on the side towards the pilot: chaff and flares, target pointer, speed brake, radio
      const on = (y, z) => meet(T, put(0.09, y / 1000, z / 1000), u.map((x) => -x)), up = n; for (const [y, z, r, h, c] of [[71, -11, 5.2, 4.5, 'bezel'], [28, 8, 6, 5, 'bezel'], [14, 21.5, 5.4, 6, 'bezel'], [58, 10, 8, 5, 'dark']]) { const p0 = put(0.0555, y / 1000, z / 1000), e = on(y, z), q = [p0, u]; void e; K.add(stand(c === 'dark' ? button(r, h, 1.6) : hat(r, h), q, up), K.uv(c), g); }
    }
    K.part(`thr_${s}`, g, [{ t: 'rotate', p: `f18/i/thr_${s}`, interp: [[-0.15, 24], [0, 18], [1, -22]], c: at(X[i], -2, PIV), a: u }]);
  }
}

// stick: the grip on its nut, turning with the arm below it; f18/i/stick_y and stick_x: degrees, aft and to the right positive
function stick(K) {
  const g = { P: [], N: [], U: [] }, T = free('stick', (x, y, z) => [-y, 0.64 + (z - 0.026), -4.049 - x]); K.add(smooth(T, 35, 1e5), K.uv('rubber'), g); for (const i of [975, 976, 978]) { K.used.add(i); K.add(geo(part(i)), K.uv('dark'), g); }
  for (const [x, y, m, c] of [[0.004, 0.791, hat(5.6, 8), 'dark'], [0.025, 0.768, hat(6.4, 8), 'dark'], [-0.021, 0.784, button(5.6, 5), 'red'], [0.03, 0.793, button(3.6, 4), 'steel'], [-0.022, 0.759, hat(4.6, 7), 'dark']]) { const q = meet(T, [x, y, -3.85], [0, 0, -1]); if (q) K.add(stand(m, q), K.uv(c), g); else console.log('no place on the stick for', x, y); }
  K.part('stick', g, [{ t: 'rotate', p: 'f18/i/stick_x', f: -1, c: [0, 0.415, -4.05], a: [0, 0, 1] }, { t: 'rotate', p: 'f18/i/stick_y', f: 1, c: [0, 0.415, -4.05], a: [1, 0, 0] }]);
}

// ---------------------------------------------------------------------------------------------------- what the lettering plates do not cover
const INK = '#e6e8e0', is = (p, v = 1) => ({ t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: p }, { t: 'value', v }] }] });
function details(K) {
  const F = (k) => K.legends[k];
  // caution lights: three columns, four rows
  { const f = frame(K, 'caut', 118, 86, [0.2964, 0.5623, -4.1252], ...level([-0.42, 0.546, 0.725], 17));
    for (const [i, n, ...L] of [[318, 'ckseat', 'CK', 'SEAT'], [322, 'apuacc', 'APU', 'ACC'], [314, 'battsw', 'BATT', 'SW'], [319, 'fcshot', 'FCS', 'HOT'], [315, 'gentie', 'GEN', 'TIE'], [323, null], [317, 'fuello', 'FUEL', 'LO'], [321, 'fces', 'FCES'], [313, null], [320, 'lgen', 'L', 'GEN'], [316, 'rgen', 'R', 'GEN'], [324, null]]) {
      const b = spin(K, f, pts(i)); K.fix(i, 'rubber'); light(K, n, f, b.u, b.v, (b.u1 - b.u0) * 0.95, (b.v1 - b.v0) * 0.9, L, { on: '#ffb52e', size: 3.1, w0: b.w1 + 0.12 }); } }
  // landing gear: handle with its red light, the two buttons beside it
  { const f = F('LANDING GEAR'), red = { P: [], N: [], U: [] }, c = mean(pts(255)); lever(K, 'gearhandle', [253, 255], f, [0, -1], [0, 1], { ang: 17, paint: 'rubber' }); const h = K.parts.at(-1); void h;
    K.add(geo({ ...part(255) }), K.uv('red'), red); for (const p of red.P) for (let k = 0; k < 3; k++) p[k] = c[k] + (p[k] - c[k]) * 1.012; const q = is('f18/lamp/gearhandle'); K.part('l_gearhandle', red, [{ t: 'select', cond: q }, { t: 'material', cond: q, em: [1, 0.25, 0.2] }, ...h.fg.filter((x) => x.t === 'rotate')]);
    press(K, 'downlock', 249, f); press(K, 'wtonesil', 250, f); }
  { const f = F('FCS PANEL'); press(K, 'fcsreset', 697, f, 'rubber', { way: 0.002 }); press(K, 'totrim', 698, f, 'dark', { way: 0.002 }); }
  { const f = F('SELECT JETT'); knob(K, 'seljett', 262, f, { steps: true, ang: [-45, 0, 45, 90, 135], paint: 'rubber' }); press(K, 'jett', 259, f, 'dark', { way: 0.002 }); }
  { const f = F('COMM'); for (const [n, ...i] of [['vox', 581, 582], ['ics', 583, 584], ['rwrtone', 587, 588], ['wpn', 585, 586], ['midsb', 595, 596], ['midsa', 591, 592], ['tcn', 589, 590], ['aux', 593, 594]]) knob(K, `v_${n}`, i, f, { mark: false }); }
  // ground power: external power and the four groups
  { const o = [-0.4184, 0.5658, -3.9663], f = K.plane('gndpwr', 63, 137, o, ...flat(1)), A = [['extpwr', 750, 48.5, 13.5], ['gndpwr1', 752, 18.5, 33.5], ['gndpwr2', 754, 48.5, 53], ['gndpwr3', 756, 18.5, 72.5], ['gndpwr4', 758, 48.5, 88.5]]; origin(f); f.paint(box(31.5, 68.5, 63, 137), PAINT.panel);
    for (const [n, i] of A) { const b = spin(K, f, pts(i - 1)), e = n === 'extpwr'; f.text(b.u, b.v + 11.2, e ? 'RESET' : 'A ON', 2.5, { fill: INK }).text(b.u + (b.u > 31 ? -8.6 : 8.6), b.v, e ? 'NORM' : 'AUTO', 2.5, { fill: INK, al: b.u > 31 ? 'end' : 'start' }).text(b.u, b.v - 10.6, e ? 'OFF' : 'B ON', 2.5, { fill: INK }).text(b.u + (b.u > 31 ? -9 : 9), b.v + 5.4, e ? 'EXT PWR' : n.slice(-1), e ? 2.7 : 4, { fill: INK, al: b.u > 31 ? 'end' : 'start' }); lever(K, n, i, f, [0, 1], [-1, 0, 1]); }
    f.text(33.5, 118, 'GND PWR', 3.2, { fill: INK }); K.fix(724, f); }
  // generator tie, nuclear consent, computer test, canopy
  { const o = [-0.465, 0.5697, -3.8402], f = K.plane('gentie', 60, 137, o, ...flat(1)); origin(f); f.paint(box(30, 68.5, 60, 137), PAINT.panel); const b = spin(K, f, pts(796)); f.text(b.u, b.v - 14, 'NORM', 2.5, { fill: INK }).text(b.u, b.v - 20, 'GEN TIE', 3, { fill: INK }).text(b.u + 11, b.v + 9, 'RESET', 2.5, { fill: INK, al: 'start' }); lever(K, 'gentie', 797, f, [0, 1]); cover(K, 'gentie', 793, 792, f, 'red'); const m = [790, 789, 788].find((i) => part(i) && /Mount|Plate/.test(part(i).name)); if (m) K.fix(m, f); }
  { const n = [1, -0.1, 0], [U, V] = level(n), f = frame(K, 'nuc', 40, 80, mean(pts(880)), U, V); lever(K, 'nuc', 879, f, [0, 1]); const g = frame(K, 'fcsbit', 40, 80, mean(pts(941)), ...level([-0.86, -0.5, 0])); lever(K, 'fcsbit', 942, g, [0, 1]); const c = frame(K, 'canopy', 40, 40, mean(pts(966)), ...level([-0.1, -0.05, 1])); lever(K, 'canopy', 971, c, [0, 1], [-1, 0, 1]); }
  // arresting hook: its handle at the edge of the front panel goes down with the hook, red light below it
  { const f = K.plane('hook', 19, 66, [0.3065, 0.6575, -4.3035], [1, 0, 0], [0, 0.99, -0.139]), P = 'f18/sw/hookhandle', g = { P: [], N: [], U: [] }, M = (w) => new THREE.Matrix4().makeTranslation(9.5, 37, -12).multiply(new THREE.Matrix4().makeRotationX(-20 * RAD)).multiply(new THREE.Matrix4().makeTranslation(0, 0, w)); origin(f);
    f.plate(box(9.5, 33, 19, 66, 1.5, 3), 0, 2.4, 0.5, PAINT.panel); f.paint(box(9.5, 33, 5.4, 38, 2.4, 4), '#050606', { w: 2.4 }); f.text(9.5, 61, 'HOOK', 3.1, { fill: INK }).text(4, 47, 'UP', 2.1, { fill: INK }).text(3.8, 18, 'DN', 2.1, { fill: INK });
    f.put(move(lathe([[2, 0], [2, 40]], 14), M(0)), g, 'steel'); f.put(move(solid(box(0, 0, 13.5, 20, 4.5, 6), null, 0, 9, 2.4, 4), M(38)), g, 'rubber'); K.part('t_hookhandle', g, [{ t: 'rotate', p: P, f: 44, c: f.at(9.5, 37, -12), a: f.uAx }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-toggle', p: P }] }] }]);
    light(K, 'hook', f, 9.5, 7.6, 13, 6.4, ['HOOK'], { on: '#ff4a35', size: 2.6, w0: 2.55 }); }
  // brake handle (pulled and turned), wing fold handle
  { const f = F('SELECT JETT'), c = mean(pts(306)), P = 'f18/sw/parkbrake', act = { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-toggle', p: P }] }] }; K.group('t_parkbrake', [[307, 'dark'], [308, 'steel'], [306, 'dark']], [{ t: 'translate', p: P, f: 0.022, a: f.n }, { t: 'rotate', p: P, f: -90, c, a: f.n }, act]);
    const q = mean(pts(343)), n = nrm(sub(q, mean(pts(342)))); K.group('t_foldhandle', [[343, 'steel'], [344, 'rubber']], [{ t: 'rotate', p: 'f18/sw/foldhandle', f: -60, c: q, a: n }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-toggle', p: 'f18/sw/foldhandle' }] }] }]); }
}

// ---------------------------------------------------------------------------------------------------- blank plates where nothing is fitted: behind the last panels of the consoles and beside them
function blanks(K) {
  // [side, inner x, outer x, front z, rear z]; metres, at the height of the panels
  const L = [[1, 0.274, 0.416, -3.659, -3.602], [1, 0.274, 0.416, -3.598, -3.483], [1, 0.274, 0.416, -3.479, -3.366], [1, 0.424, 0.472, -3.833, -3.745], [1, 0.424, 0.476, -3.741, -3.62], [1, 0.424, 0.482, -3.616, -3.49], [1, 0.424, 0.488, -3.486, -3.366],
    [-1, 0.274, 0.416, -3.441, -3.366], [-1, 0.274, 0.325, -3.496, -3.446], [-1, 0.424, 0.482, -3.538, -3.476]];
  L.forEach(([s, x0, x1, z0, z1], i) => {
    const F = K.legends[s > 0 ? 'KY58 AFT' : 'OBOGS'], n = F.n, o = F.at(0, 0, 0), [U, V] = level(n), y = (x, z) => o[1] - (n[0] * (x - o[0]) + n[2] * (z - o[2])) / n[1], xl = s > 0 ? x0 : -x1;
    const f = K.plane(`blank${i}`, 2, 2, [xl, y(xl, z1), z1], U, V), W = ((x1 - x0) / U[0]) * 1000, H = ((z1 - z0) / -V[2]) * 1000; origin(f);
    f.put(solid(box(W / 2, H / 2, W, H, 2, 3), null, -4, 0, 0.7, 2), undefined, 'panel');
    const e = 5.5, R = H > 100 ? [e, H / 2, H - e] : [e, H - e];
    for (const u of [e, W - e]) for (const v of R) { f.put(solid(circle(u, v, 3.1, 14), null, -0.5, 0.7, 0.3, 1), undefined, 'screw'); const a = (u * 7 + v * 13 + i * 40) * RAD, q = (x, w) => [u + x * Math.cos(a) - w * Math.sin(a), v + x * Math.sin(a) + w * Math.cos(a)]; f.put(solid([q(-2.4, -0.4), q(2.4, -0.4), q(2.4, 0.4), q(-2.4, 0.4)], null, 0.5, 0.78, 0, 1), undefined, 'rubber'); }
  });
}

// ---------------------------------------------------------------------------------------------------- floor and walls: what one walks on is dark
function tub(K) {
  for (const i of [981, 10981, 988, 10988, 990, 10990]) if (part(i)) K.fix(i, 'bezel'); // sills and bow: black, nothing may shine in the windscreen
  for (const i of [991, 10991, 987, 10987, 982, 10982]) { const p = part(i); if (!p || K.used.has(i)) continue; K.used.add(i); const T = tris(p), low = (t) => { const c = (t.v[0][1] + t.v[1][1] + t.v[2][1]) / 3; return Math.abs(t.m[1]) > 0.35 && c < 0.5; }, A = T.filter(low), B = T.filter((t) => !low(t)); if (A.length) K.add(smooth(A, 32, 1e5), K.uv('floor')); if (B.length) K.add(smooth(B, 32, 1e5), K.uv('gull')); }
}

export function rest(K) { hood(K); throttles(K); stick(K); details(K); blanks(K); tub(K); void own; void write3; void RAD; }
