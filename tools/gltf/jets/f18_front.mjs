// The front of the F/A-18C's office: what the parts of the source leave open. Keys and lamps with their lettering, windows of the displays,
// faces and hands of the instruments, the glass of the head-up display. Millimetres on a frame in front of each unit: w = 0 at its foremost
// point, measured on the source (_dbg/f18/depth.py, probe.mjs).
import { add, sub, dot, nrm, cross, box, circle, solid, smooth, move, RAD, THREE, PAINT, part, pts, mean, spin, origin, glass, glow, lever, knob, level, top, write3, own, boxOf } from './f18_kit.mjs';
import { lathe, rounded } from './kit.mjs';

const SLOPE = [-0.42, 0.546, 0.725], INK = '#e6e8e0', clamp = (x, a, b) => Math.max(a, Math.min(b, x)), at = (u, v, w = 0, turn = 0) => new THREE.Matrix4().makeTranslation(u, v, w).multiply(new THREE.Matrix4().makeRotationZ(turn * RAD));
const RIGHT = [1, 0, 0], UP = [0, 1, 0], LEAN = [0, 0.974, -0.225], LOW = [0, 0.99, -0.139];
// frame of a turned instrument: corner and middle [u, v] as measured on the level frame, then turned round the middle
export const seat = (K, name, o, n, [cu, cv], turn = 0) => { const [U, V] = level(n), c = add(add(o, U, cu / 1000), V, cv / 1000), [A, B] = level(n, turn); return frame(K, name, 2 * cu, 2 * cv, add(add(c, A, -cu / 1000), B, -cv / 1000), A, B); };
// frame without a picture of its own
export const frame = (K, name, W, H, o, U, V) => { const f = K.face(name, W, H, 0, 0, { at: o, U, V }); origin(f); return f; };
const is = (p, v = 1) => ({ t: 'condition', k: [{ t: 'equals', k: [{ t: 'property', v: p }, { t: 'value', v }] }] });

// solid piece w x h (P: another outline round 0, 0) with a picture of its own, at (u, v) of a frame
export function chip(K, f, u, v, w, h, w0, w1, { P, r = 1.2, bev = 0.5, fill = PAINT.rubber, draw, turn = 0, seg = 2 } = {}) {
  const X = K.sheet(w, h, fill), S = K.size, g = solid(P || box(0, 0, w, h, r, 3), null, w0, w1, bev, seg); draw?.(X, w / 2, h / 2);
  g.U = g.P.map(([x, y]) => [(X.rx + clamp(x + w / 2, 0.25, w - 0.25)) / S, (X.ry + clamp(h / 2 - y, 0.25, h - 0.25)) / S]); return move(move(g, at(u, v, 0, turn)), f.M);
}
const tap = (name, f, way = 0.0009) => [{ t: 'translate', p: `f18/k/${name}`, f: -way, a: f.n }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-assign', p: `f18/k/${name}`, v: 1 }] }] }];
// key that can be pressed; lamp: shines while f18/lamp/<lamp> is 1
export function key(K, name, f, u, v, w, h, w0, w1, draw, { lamp, ...o } = {}) { K.part(`k_${name}`, chip(K, f, u, v, w, h, w0, w1, { draw, ...o }), [...(lamp ? [glow(lamp)] : []), ...tap(name, f)]); }
// round button, hollow on top
function stud(K, name, f, u, v, r, w0, w1) { const g = { P: [], N: [], U: [] }; f.put(move(lathe([[r, w0], [r, w1 - 0.6], [r - 0.6, w1], [r * 0.62, w1 - 0.35], [0, w1 - 0.6]], 16), at(u, v)), g, 'rubber'); K.part(`k_${name}`, g, tap(name, f)); }
// caption light: dark letters on a dark cap; bright picture over it while f18/lamp/<name> is 1
export function light(K, name, f, u, v, w, h, L, { on = '#ffb52e', off = '#3d4043', cap = '#0b0c0d', size = 2, w0 = 0, sx = 0.92, turn = 0, draw } = {}) {
  const put = (X, c) => (draw ? draw(X, c) : X.lines(w / 2, h / 2, L, size, { fill: c, sx })), A = K.sheet(w, h, cap); put(A, off); K.add(f.quad(u, v, w, h, w0, A), null); if (name === null) return;
  const B = K.sheet(w, h, '#0a0a08'); put(B, on); const c = is(`f18/lamp/${name}`); K.part(`l_${name}`, f.quad(u, v, w, h, w0 + 0.12, B), [{ t: 'select', cond: c }, { t: 'material', cond: c, em: [1, 1, 1] }]); void turn;
}

// ---------------------------------------------------------------------------------------------------- up-front control, HUD panel
function ufc(K) {
  const f = frame(K, 'ufc', 173, 114.3, [-0.0865, 0.9655, -4.1667], RIGHT, UP), C = [35.25, 54, 72.75], R = [75.25, 56.5, 37.75, 19], L = ['1', '2 N', '3', '4 W', '5', '6 E', '7', '8 S', '9', 'CLR', '0', 'ENT'];
  L.forEach((s, i) => { const [a, b] = s.split(' '); key(K, `ufc_${a.toLowerCase()}`, f, C[i % 3], R[Math.floor(i / 3)], 11.6, 11.6, -2.6, -1, (X, u, v) => { X.text(u - (b ? 1.4 : 0), v, a, a.length > 1 ? 2.9 : 5, { fill: INK, sx: 0.95 }); if (b) X.text(u + 3.1, v + 2, b, 2.5, { fill: INK }); }); });
  [97.75, 77.5, 57.25, 37, 16.75].forEach((v, i) => stud(K, `ufc_o${i + 1}`, f, 93.4, v, 4.1, -3, 0.2)); stud(K, 'ufc_ip', f, 11.6, 91.5, 4.1, -3, 0.2);
  key(K, 'ufc_emcon', f, 160.25, 71, 11.6, 11.6, -2.6, -1, (X, u, v) => { X.text(u, v + 2.1, 'EM', 2.8, { fill: INK }).text(u, v - 2.1, 'CON', 2.8, { fill: INK }); });
  // scratch pad, option windows, channels: one picture for all
  const w = (u0, u1, v0, v1) => box((u0 + u1) / 2, (v0 + v1) / 2, u1 - u0, v1 - v0); glass(K, 'f18_ufc', f, [w(25, 82.25, 91.25, 104), w(104.5, 147.5, 91.5, 103.8), w(104.5, 147.5, 71.25, 83.5), w(104.5, 147.5, 51, 63), w(104.5, 147.5, 30.75, 42.5), w(104.5, 147.5, 10.25, 22.25), w(7.5, 18.5, 10.25, 22.25), w(154.75, 165.75, 10.25, 22.25)], -2.9);
  const g = frame(K, 'row', 180, 40, [-0.0899, 0.9311, -4.173], RIGHT, UP); [['ap', 'A/P'], ['iff', 'IFF'], ['tcn', 'TCN'], ['ils', 'ILS'], ['dl', 'D/L'], ['bcn', 'BCN'], ['on', 'ON', 'OFF']].forEach(([n, ...s], i) => key(K, `ufc_${n}`, g, 39.25 + 16.92 * i, 23.25, 11.6, 11.6, -6.2, -4.6, (X, u, v) => X.lines(u, v, s, 2.7, { fill: INK })));
  lever(K, 'adf', 125, f, [0, 1], [-1, 0, 1], { ang: 12 }); knob(K, 'vol1', 51, f, { paint: 'rubber' }); knob(K, 'vol2', 52, f, { paint: 'rubber' }); knob(K, 'ufcbrt', 53, f, { paint: 'rubber' }); for (const [n, i] of [['comm1', 124], ['comm2', 123]]) knob(K, n, i, axis(K, i), { mark: false, step: 1 / 24 });
  knob(K, 'blacklevel', 104, f, {}); knob(K, 'aoabrt', 105, f, {});
}
// frame along the length of a turned part (its longest direction, towards the pilot)
function axis(K, id) {
  const P = pts(id), c = mean(P); let d = nrm([0, 0.3, 1]); for (let n = 0; n < 40; n++) { const s = [0, 0, 0]; for (const p of P) { const q = sub(p, c), k = dot(q, d); for (let j = 0; j < 3; j++) s[j] += q[j] * k; } d = nrm(s); } if (d[2] < 0) d = d.map((x) => -x);
  const u = nrm(sub(RIGHT, d.map((x) => x * d[0]))); return frame(K, `axis${id}`, 20, 20, c, u, cross(d, u));
}

// ---------------------------------------------------------------------------------------------------- engine and fuel display, station lights
function ifei(K) {
  const f = frame(K, 'ifei', 165.1, 120.7, [-0.2673, 0.6897, -4.3061], RIGHT, [0, 0.99, -0.14]), cut = (u0, u1, v0, v1, c = 7) => rounded([[u0 + c, v0], [u1 - c, v0], [u1, v0 + c], [u1, v1 - c], [u1 - c, v1], [u0 + c, v1], [u0, v1 - c], [u0, v0 + c]], 0.5, 1);
  glass(K, 'f18_ifei', f, [cut(12.75, 76.25, 17.25, 103.75), cut(109.25, 152.5, 54.5, 103.75), cut(109.25, 152.5, 17.25, 46.5)], -7.1);
  [['mode', 'MODE', 100], ['qty', 'QTY', 85], ['up', '\u25b2', 69.6], ['down', '\u25bc', 54.4], ['zone', 'ZONE', 39.1], ['et', 'ET', 23.9]].forEach(([n, s, v]) => key(K, `ifei_${n}`, f, 92.75, v, 16, 9.6, -0.6, 0.6, (X, a, b) => (s.length > 1 ? X.text(a, b, s, 3, { fill: INK }) : X.paint(n === 'up' ? [[a - 2.6, b - 1.9], [a + 2.6, b - 1.9], [a, b + 2.3]] : [[a - 2.6, b + 1.9], [a, b - 2.3], [a + 2.6, b + 1.9]], INK)), { r: 0.8 }));
  const s = frame(K, 'stations', 44.4, 109.5, [-0.3156, 0.662, -4.3097], RIGHT, LOW), G = { on: '#74e36a', size: 3 }, b = (n, t, u, v, w, h, k, o = {}) => (k ? key(K, `st_${n}`, s, u, v, w, h, -1.2, 0.2, (X, x, y) => X.text(x, y, t, 3, { fill: '#c9ccc6' }), { lamp: `st_${n}`, r: 0.8 }) : light(K, `st_${n}`, s, u, v, w, h, [t], { ...G, w0: -2, ...o }));
  b('ctr', 'CTR', 21.6, 94.4, 14, 14, 1); b('li', 'LI', 13, 77.5, 14, 14, 1); b('ri', 'RI', 30.4, 77.5, 14, 14, 1); b('lo', 'LO', 13, 59.6, 14, 14, 1); b('ro', 'RO', 30.4, 59.6, 14, 14, 1); b('nose', 'NOSE', 21.6, 43.4, 14, 6.4); b('left', 'LEFT', 13, 32.4, 14, 8); b('right', 'RIGHT', 30.4, 32.4, 14, 8, 0, { size: 2.7 }); b('half', 'HALF', 13, 22.4, 14, 8); b('full', 'FULL', 30.4, 22.4, 14, 8); b('flaps', 'FLAPS', 21.6, 10.7, 14, 8, 0, { on: '#ffb52e', size: 2.8 });
}

// ---------------------------------------------------------------------------------------------------- warning, caution and advisory lights beside the up-front control
function eyebrow(K) {
  const RED = '#ff4a34', GRN = '#74e36a', YEL = '#ffc23a', V = [73.5, 64.5, 55.5, 46.5, 37.5, 28.5], w0 = -15.95, two = (s) => (s.includes('/') ? s.split('/') : s.includes(' ') && s.length > 5 ? s.split(' ') : [s]);
  const l = frame(K, 'ewl', 120.4, 91.2, [-0.2156, 1.0181, -4.2333], RIGHT, LEAN), r = frame(K, 'ewr', 120.4, 91.2, [0.0953, 1.0181, -4.2333], RIGHT, LEAN), lamp = (f, n, s, u, v, on) => light(K, n, f, u, v, 12.6, 6.6, s ? two(s) : [], { on, size: s && two(s).length > 1 ? 1.9 : 2.3, w0 });
  [['go', 'GO', GRN], ['lbleed', 'L BLEED', RED], ['spdbrk', 'SPD BRK', GRN], ['lbar_r', 'L BAR', RED], ['lbar_g', 'L BAR', GRN]].forEach(([n, s, c], i) => lamp(l, n, s, 85, V[i], c)); [['nogo', 'NO GO', YEL], ['rbleed', 'R BLEED', RED], ['stby', 'STBY', GRN], ['rec', 'REC', GRN], ['xmit', 'XMIT', GRN], ['aspj', 'ASPJ OH', YEL]].forEach(([n, s, c], i) => lamp(l, n, s, 102, V[i], c));
  [['disp', 'DISP', GRN], ['sam', 'SAM', RED], ['ai', 'AI', RED], ['aaa', 'AAA', RED], ['cw', 'CW', RED]].forEach(([n, s, c], i) => lamp(r, n, s, 35.5, V[i], c)); lamp(r, 'rcdr', 'RCDR ON', 18.5, V[0], GRN); for (let i = 1; i < 6; i++) lamp(r, null, '', 18.5, V[i]);
  // the two large ones between them: master caution goes out when it is pressed
  key(K, 'mcaution', l, 64, 60, 17, 17, -17, -12.6, (X, u, v) => X.lines(u, v, ['MASTER', 'CAUTION'], 2.7, { fill: YEL, sx: 0.9 }), { lamp: 'mcaution', r: 1 }); key(K, 'apufire', r, 56.4, 60, 17, 17, -17, -12.6, (X, u, v) => X.lines(u, v, ['APU', 'FIRE'], 3.4, { fill: RED }), { lamp: 'apufire', r: 1 });
  key(K, 'fire_l', l, 39.6, 60, 16, 17.5, -2.6, -1.4, (X, u, v) => X.text(u, v, 'FIRE', 4.4, { fill: RED }), { lamp: 'fire_l', r: 1 }); key(K, 'fire_r', r, 80.8, 60, 16, 17.5, -2.6, -1.4, (X, u, v) => X.text(u, v, 'FIRE', 4.4, { fill: RED }), { lamp: 'fire_r', r: 1 });
}

// ---------------------------------------------------------------------------------------------------- displays
const RIM = [18.5, 148.5, 16, 146], panes = (K, obj, f, [u0, u1, v0, v1], r, w) => glass(K, obj, f, [box((u0 + u1) / 2, (v0 + v1) / 2, u1 - u0, v1 - v0, r, 6)], w);
// push button of a display: a cap of its own over the one of the source; turn: degrees
function tile(K, name, f, u, v, w, h, { turn = 0, sign, fill = '#34383b', size = 4.2 } = {}) { const w0 = top(f, u, v, 3); key(K, name, f, u, v, w, h, w0 - 1, w0 + 0.9, sign && ((X, x, y) => X.text(x, y, sign, size, { fill: INK })), { fill, turn, r: 0.9, bev: 0.45 }); }
// the twenty of a display, numbered as in the aircraft: 1-5 left from below, 6-10 top from the left, 11-15 right from above, 16-20 below from the right
const twenty = (K, name, f, [l, r, b, t], us, vs, s) => [...vs.map((v) => [l, v]), ...us.map((u) => [u, t]), ...[...vs].reverse().map((v) => [r, v]), ...[...us].reverse().map((u) => [u, b])].forEach(([u, v], i) => tile(K, `${name}_${i + 1}`, f, u, v, s, s));
function displays(K) {
  // both displays have the same front: one picture for the two, lettered at the knobs
  const W = 166.7, H = 175.9, A = K.plane('ddi', W, H, [0.0991, 0.8857, -4.189], RIGHT, LEAN), dx = 0.364, B = frame(K, 'ddi_l', W, H, [0.0991 - dx, 0.8857, -4.189], RIGHT, LEAN); origin(A); A.paint(box(W / 2, H / 2, W, H), PAINT.bezel);
  A.text(83.5, 171.5, 'OFF', 0.1, { fill: PAINT.bezel }); for (const [a, s, al] of [[-52, 'OFF', 'end'], [0, 'NIGHT', 'middle'], [52, 'DAY', 'start']]) A.text(83.5 + Math.sin(a * RAD) * 11.5, 165 + Math.cos(a * RAD) * 9, s, 2.5, { fill: INK, al }); A.text(10.8, 22.5, 'BRT', 2.6, { fill: INK }).text(156, 22.5, 'CONT', 2.6, { fill: INK, sx: 0.85 });
  K.fix(0, A); { const p = part(7); K.used.add(7); K.add(smoothPart(p), (q) => A.uvAt([q[0] + dx, q[1], q[2]])); }
  panes(K, 'f18_ddir', A, RIM, 18, -23.6); panes(K, 'f18_ddil', B, RIM, 18, -23.6);
  for (const [n, f, top, brt, cont] of [['ddir', A, 6, 5, 4], ['ddil', B, 13, 12, 11]]) { knob(K, `${n}_mode`, top, f, { steps: true, ang: [-52, 0, 52] }); knob(K, `${n}_brt`, brt, f, {}); knob(K, `${n}_cont`, cont, f, {}); }
  const M = K.plane('mpcd', 167, 182.4, [-0.0835, 0.6491, -4.2054], RIGHT, LEAN); origin(M); M.paint(box(83.5, 91.2, 167, 182.4), PAINT.bezel);
  M.text(70, 168, 'OFF', 2.4, { fill: INK, al: 'end' }).text(97, 168, 'BRT', 2.4, { fill: INK, al: 'start' }); for (const [u, v, s, turn] of [[17.5, 152.6, 'NIGHT', 45], [36.4, 171.6, 'DAY', 45], [149.5, 152.6, 'SYM', -45], [6.4, 23.2, 'GAIN', 0], [160.6, 23.2, 'CONT', 0]]) M.text(u, v, s, 2.1, { fill: INK, rot: -turn });
  K.fix(160, M); panes(K, 'f18_mpcd', M, [17, 150, 14, 146], 3, -20.8);
  const us = [43, 63.25, 83.5, 103.75, 124], vs = [38, 58.25, 78.5, 98.75, 119]; twenty(K, 'ddil', B, [9, 158, 8, 154], us, vs, 9.4); twenty(K, 'ddir', A, [9, 158, 8, 154], us, vs, 9.4); twenty(K, 'mpcd', M, [6.5, 160.5, 6.5, 155.5], [45, 64.25, 83.5, 102.75, 122], [37.5, 57.75, 78, 98, 118.5], 9.2);
  // its four rockers: night and day, symbols, gain, contrast
  const rock = (n, u, v, w, h, turn, a, b, x = 0, y = 1) => { const t = turn * RAD, d = (x ? w : h) / 2 + 0.15; for (const [k, s, c] of [[1, b, 'up'], [-1, a, 'dn']]) { const p = x * d * k, q = y * d * k; tile(K, `${n}_${c}`, M, u + p * Math.cos(t) - q * Math.sin(t), v + p * Math.sin(t) + q * Math.cos(t), w, h, { turn, sign: s, size: 3.6 }); } };
  rock('mpcd_day', 26.7, 162, 6, 9, 45, '●', '☀', 1, 0); rock('mpcd_sym', 140.3, 162, 6, 9, -45, '−', '+', 1, 0); rock('mpcd_gain', 6.5, 12, 9.2, 6.6, 0, '−', '+'); rock('mpcd_cont', 160.5, 12, 9.2, 6.6, 0, '−', '+');
}
const smoothPart = (p) => { const T = []; const q = pts(p.i); for (let i = 0; i < q.length; i += 3) { const v = [q[i], q[i + 1], q[i + 2]], m = cross(sub(v[1], v[0]), sub(v[2], v[0])), l = Math.hypot(...m); if (l > 1e-13) T.push({ v, m: m.map((x) => x / l), l }); } return smooth(T, 32, 1e5); };

// ---------------------------------------------------------------------------------------------------- instruments
const G0 = '#0b0c0d', pol = (u, v, r, a) => [u + Math.sin(a * RAD) * r, v + Math.cos(a * RAD) * r], along = (T, x) => { let i = 0; while (i + 2 < T.length && x > T[i + 1][0]) i++; const [a, b] = T[i], [c, d] = T[i + 1]; return b + ((d - b) * (x - a)) / (c - a); };
// face of an instrument: round picture on the foremost surface of the source; gives its depth
function dial(K, f, u, v, r, draw) { const w0 = Math.max(...[[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([a, b]) => top(f, u + a * r, v + b * r, 0.5))) + 0.15; const X = K.sheet(r * 2, r * 2, G0), S = K.size, g = { P: [], N: [], U: [] }, n = 40, q = (i) => { const a = (i / n) * 2 * Math.PI, x = Math.cos(a) * r, y = Math.sin(a) * r; return [f.at(u + x, v + y, w0), [(X.rx + r + x * 0.985) / S, (X.ry + r - y * 0.985) / S]]; }, c = [f.at(u, v, w0), [(X.rx + r) / S, (X.ry + r) / S]]; draw(X, r, r); for (let i = 0; i < n; i++) for (const [p, t] of [c, q(i), q(i + 1)]) { g.P.push(p); g.N.push(f.n); g.U.push(t); } K.add(g, null); return w0; }
const hand = (K, name, f, u, v, o) => f.needle(name, u, v, { fill: 'white', hub: 2, hubc: 'dark', th: 0.5, ...o });
function dials(K) {
  const F = (n, x, y, z, V = LOW, U = RIGHT, W = 60) => frame(K, n, W, W, [x, y, z], U, V), W = { fill: INK };
  // stand-by airspeed
  { const f = F('ias', 0.1074, 0.6625, -4.3064), T = [[0, 0], [60, 14], [100, 55], [150, 100], [200, 143], [300, 200], [400, 238], [500, 269], [600, 295], [700, 317], [800, 335], [850, 343]];
    const w = dial(K, f, 30, 30, 23.6, (X, u, v) => { for (let k = 60; k <= 850; k += k < 200 ? 10 : 50) X.tick(u, v, k % 100 && !(k < 200 && k % 50 === 0) ? 20.2 : 18.4, 22.4, along(T, k), k % 100 ? 0.3 : 0.6, INK); X.round(u, v, 15, [[along(T, 100), '1'], [along(T, 150), '1.5'], [along(T, 200), '2'], [along(T, 300), '3'], [along(T, 400), '4'], [along(T, 500), '5'], [along(T, 600), '6'], [along(T, 700), '7'], [along(T, 800), '8']], 3.4, W); X.text(u, v + 8, 'KNOTS', 1.9, W).text(u, v - 7.6, 'X 100', 1.9, W); });
    hand(K, 'ias', f, 30, 30, { L: 21, tail: 5, w: 1.7, w0: w + 0.6, prop: 'f18/i/ias', interp: T }); }
  // stand-by altimeter: hundreds by the hand, thousands on drums
  { const f = F('alt', 0.1759, 0.6642, -4.2941), D = strip(K, 4.6, 6.4);
    const w0 = dial(K, f, 30, 30, 23.4, (X, u, v) => { for (let k = 0; k < 50; k++) X.tick(u, v, k % 5 ? 20.4 : 18.4, 22.4, k * 7.2, k % 5 ? 0.3 : 0.6, INK); X.round(u, v, 15.4, Array.from({ length: 10 }, (_, k) => [k * 36, String(k)]), 3.8, W); X.text(u, v - 9.2, 'ALT', 2, W).text(u + 7.6, v - 6.4, '29.92', 2.3, { fill: '#ffffff' }); X.paint(box(u - 5.4, v + 5.6, 10.6, 7.2), '#050606', { stroke: '#50555a', sw: 0.3 }).text(u + 5.6, v + 5.6, '00', 4.2, W); });
    f.drum('alt10k', 30 - 7.9, 35.6, D, { prop: 'f18/i/alt10k', w: 4.4, h: 6.4, w0: w0 + 0.2 }); f.drum('alt1k', 30 - 3.1, 35.6, D, { prop: 'f18/i/alt1k', w: 4.4, h: 6.4, w0: w0 + 0.2 }); hand(K, 'alt', f, 30, 30, { L: 21, tail: 5, w: 1.7, w0: w0 + 0.8, prop: 'f18/i/alt100', interp: [[0, 0], [1000, 360]] }); }
  // vertical speed
  { const f = F('vsi', 0.2446, 0.6629, -4.3031), T = [[-6000, -170], [-4000, -143], [-2000, -100], [-1000, -62], [0, 0], [1000, 62], [2000, 100], [4000, 143], [6000, 170]].map(([a, b]) => [a, b - 90]);
    const w = dial(K, f, 30, 30, 23.4, (X, u, v) => { for (let k = -6000; k <= 6000; k += Math.abs(k) < 1000 || k === -1000 ? 100 : 500) X.tick(u, v, k % 1000 ? 20.4 : 18.4, 22.4, along(T, k), k % 1000 ? 0.3 : 0.6, INK); for (const s of [-1, 1]) for (const k of [1, 2, 4, 6]) X.text(...pol(u, v, 14.8, along(T, s * k * 1000)), String(k), 3.6, W); X.text(...pol(u, v, 14.6, -90), '0', 3.6, W); X.text(u + 3, v + 4.6, 'UP', 2, W).text(u + 3, v - 4.6, 'DOWN', 2, W).text(u + 8, v, '1000 FPM', 1.5, W); });
    hand(K, 'vsi', f, 30, 30, { L: 21, tail: 5, w: 1.7, w0: w + 0.6, prop: 'f18/i/vsi', interp: T }); }
  // attitude: ball, wings, bank marks, slip
  { const f = F('adi', 0.1187, 0.7311, -4.2854, LOW, RIGHT, 82.6), r = 27, X = K.sheet(TAU(r), Math.PI * r * 0.62, null), k = (X.H / 180); X.paint(box(X.W / 2, X.H * 0.75, X.W, X.H / 2), '#8d969b').paint(box(X.W / 2, X.H * 0.25, X.W, X.H / 2), '#16181a').line(0, X.H / 2, X.W, X.H / 2, 0.7, '#f2f3ee');
    for (let b = 0; b < 8; b++) for (let p = -80; p <= 80; p += 10) { if (!p) continue; const u = (b + 0.5) * X.W / 8, v = X.H / 2 + p * k, c = p > 0 ? '#101112' : '#eceee8', w = p % 30 ? 3.4 : 6; X.line(u - w, v, u + w, v, 0.45, c); if (p % 30 === 0) X.text(u - w - 2.6, v, String(Math.abs(p)), 2.4, { fill: c }).text(u + w + 2.6, v, String(Math.abs(p)), 2.4, { fill: c }); }
    f.ball('ball', 41.3, 43, r, X, { w0: -r - 12, pitch: 'f18/i/pitch', roll: 'f18/i/roll' }); // in front of the hollow of the case
    const c = f; for (const s of [-1, 1]) c.put(solid(s < 0 ? [[-19, -0.7], [-7, -0.7], [-7, -3.4], [-5.8, -3.4], [-5.8, 0.7], [-19, 0.7]].map(([a, b]) => [41.3 + a, 43 + b]) : [[5.8, -3.4], [7, -3.4], [7, -0.7], [19, -0.7], [19, 0.7], [5.8, 0.7]].map(([a, b]) => [41.3 + a, 43 + b]), null, -10.4, -9.9, 0.1, 1), undefined, 'yellow'); c.put(solid(circle(41.3, 43, 0.9, 10), null, -10.4, -9.8, 0.1, 1), undefined, 'yellow');
    const S = K.sheet(66.5, 66.5, G0), ring = solid(circle(0, 0, 33.2, 40), [circle(0, 1.7, 25.6, 40).reverse()], -12, -11.2, 0, 1), Z = K.size; for (const a of [-90, -60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60, 90]) S.tick(33.25, 34.95, 26.4, a % 30 ? 28.4 : 30.2, a, a % 30 ? 0.4 : 0.7, INK); S.paint(box(33.25, 4.6, 15, 4.4, 2), '#e2e4dc').line(31.1, 2.6, 31.1, 6.6, 0.3, '#111').line(35.4, 2.6, 35.4, 6.6, 0.3, '#111');
    ring.U = ring.P.map(([x, y]) => [(S.rx + clamp(x + 33.25, 0.3, 66.2)) / Z, (S.ry + clamp(33.25 - y, 0.3, 66.2)) / Z]); K.add(move(move(ring, at(41.3, 41.3)), f.M), null); const g = { P: [], N: [], U: [] }; f.put(solid(circle(41.3, 12.65, 1.7, 14), null, -11, -10.6, 0.2, 1), g, 'rubber'); K.part('slip', g, [{ t: 'translate', p: 'f18/i/slip', f: 0.001, a: f.uAx }]); }
  // radar altimeter
  { const f = seat(K, 'radalt', [0.2486, 0.6041, -4.1703], SLOPE, [36.5, 37.5], 17), T = [[0, 0], [100, 30], [200, 58], [300, 86], [400, 111], [500, 134], [600, 155], [800, 188], [1000, 212], [2000, 258], [3000, 284], [4000, 302], [5000, 316]], a = 0;
    const w = dial(K, f, 36.5, 37.5, 23.4, (X, u, v) => { for (let k = 0; k <= 5000; k += k < 500 ? 20 : k < 1000 ? 50 : 500) X.tick(u, v, k % 100 ? 20.6 : 18.6, 22.4, along(T, k) + a, k % 100 ? 0.3 : 0.6, INK); for (const [k, s] of [[0, '0'], [100, '1'], [200, '2'], [300, '3'], [400, '4'], [500, '5'], [600, '6'], [800, '8'], [1000, '10'], [2000, '20'], [3000, '30'], [4000, '40'], [5000, '50']]) X.text(...pol(u, v, 15.2, along(T, k) + a), s, 3, { ...W, rot: a }); X.text(...pol(u, v, 5.5, 150), 'FEET', 1.8, { ...W, rot: a }).text(...pol(u, v, 8.3, 150), 'X 100', 1.8, { ...W, rot: a }); });
    hand(K, 'radalt', f, 36.5, 37.5, { L: 21, tail: 5, w: 1.7, w0: w + 1, prop: 'f18/i/radalt', interp: T.map(([x, y]) => [x, y + a]) }); hand(K, 'radbug', f, 36.5, 37.5, { L: 23, tail: -18.6, w: 3.2, w0: w + 0.4, hub: 0, fill: 'yellow', prop: 'f18/i/radbug', interp: T.map(([x, y]) => [x, y + a]) }); knob(K, 'radbug', 329, f, { step: 0.05 }); }
  small(K);
}
const TAU = (r) => 2 * Math.PI * r;
const strip = (K, w, h) => K.strip({ w, h, size: h * 0.72 });
// the little ones: pressures, volts, cabin height, clock
function small(K) {
  const CV = [0, 0.889, -0.458], F = (n, o, U, V, W = 40) => frame(K, n, W, W, o, U, V), T = (n, a0, a1, m) => Array.from({ length: n + 1 }, (_, i) => [i * m, a0 + ((a1 - a0) * i) / n]), W = { fill: INK };
  { const f = seat(K, 'hyd', [0.2694, 0.5581, -4.1465], SLOPE, [20, 20], 17), t = T(5, -135, 135, 1000); const w = dial(K, f, 20, 20, 16.4, (X, u, v) => { for (let k = 0; k <= 50; k++) X.tick(u, v, k % 10 ? 14 : 12.6, 15.6, along(t, k * 100), k % 10 ? 0.25 : 0.5, INK); for (let k = 0; k <= 5; k++) X.text(...pol(u, v, 10, along(t, k * 1000)), String(k), 2.8, W); X.text(u, v + 4.8, 'HYD', 1.8, W).text(u, v - 5.2, 'PRESS', 1.6, W).text(u, v - 11, 'PSI X 1000', 1.4, W); }); hand(K, 'hyd1', f, 20, 20, { L: 14.5, tail: 3, w: 1.3, w0: w + 0.6, prop: 'f18/i/hyd1', interp: t, hub: 1.5 }); hand(K, 'hyd2', f, 20, 20, { L: 14.5, tail: 3, w: 1.3, w0: w + 1.3, prop: 'f18/i/hyd2', interp: t, hub: 1.5, fill: 'yellow' }); }
  { const f = seat(K, 'brake', [-0.3643, 0.5623, -4.0948], [0.42, 0.546, 0.725], [20, 20], -17), t = T(4, -135, 90, 1000); const w = dial(K, f, 20, 20, 16.4, (X, u, v) => { X.arc(u, v, 14.6, along(t, 0), along(t, 1500), 1.4, '#a8281c').arc(u, v, 14.6, along(t, 2600), along(t, 3400), 1.4, '#3e9a48'); for (let k = 0; k <= 20; k++) X.tick(u, v, k % 5 ? 13.6 : 12.4, 15.6, along(t, k * 200), k % 5 ? 0.25 : 0.5, INK); for (let k = 0; k <= 4; k++) X.text(...pol(u, v, 9.8, along(t, k * 1000)), String(k), 2.8, W); X.text(u + 5, v - 6.6, 'BRAKE', 1.7, W).text(u + 5, v - 9.4, 'PSI X 1000', 1.3, W); }); hand(K, 'brake', f, 20, 20, { L: 14.5, tail: 3, w: 1.3, w0: w + 0.6, prop: 'f18/i/brake', interp: t, hub: 1.5 }); }
  { const f = F('cabin', [0.0239, 0.4109, -4.1686], RIGHT, CV, 60), t = T(5, -150, 150, 10000); const w = dial(K, f, 30, 30, 23.4, (X, u, v) => { for (let k = 0; k <= 50; k++) X.tick(u, v, k % 10 ? 20 : 18, 22.4, along(t, k * 1000), k % 5 ? 0.25 : 0.5, INK); for (let k = 0; k <= 5; k++) X.text(...pol(u, v, 14.6, along(t, k * 10000)), String(k * 10), 3.4, W); X.text(u, v + 6, 'CABIN', 2, W).text(u, v - 6, 'ALT', 2, W).text(u, v - 17.4, 'FT X 1000', 1.8, W); }); hand(K, 'cabin', f, 30, 30, { L: 20, tail: 5, w: 1.6, w0: w + 0.6, prop: 'f18/i/cabin', interp: t }); }
  { const f = F('volt', [0.2852, 0.5513, -4.083], ...flat(-1)), w = dial(K, f, 20, 20, 16.4, (X, u, v) => { for (const s of [-1, 1]) { for (let k = 16; k <= 30; k++) X.tick(u, v, k % 2 ? 13.6 : 12.4, 15.4, s * (180 - along([[16, 160], [30, 20]], k)), k % 2 ? 0.25 : 0.5, INK); for (const k of [16, 20, 24, 28]) X.text(...pol(u, v, 9.8, s * (180 - along([[16, 160], [30, 20]], k))), String(k), 2.2, W); } X.text(u - 4, v + 4.6, 'U', 2.4, W).text(u + 4, v + 4.6, 'E', 2.4, W).text(u, v - 11.6, 'DC VOLTS', 1.6, W); }); const q = (s) => [[0, s * 20], [16, s * 20], [30, s * 160]]; hand(K, 'voltu', f, 20, 20, { L: 13.6, tail: 2, w: 1.2, w0: w + 0.6, prop: 'f18/i/voltu', interp: q(-1), hub: 1.4 }); hand(K, 'volte', f, 20, 20, { L: 13.6, tail: 2, w: 1.2, w0: w + 1.2, prop: 'f18/i/volte', interp: q(1), hub: 1.4 }); }
  // clock in place of the blank cover
  { const o = spin(K, frame(K, 'c0', 60, 60, [0.0239, 0.4623, -4.2076], RIGHT, CV), pts(240)), f = frame(K, 'clock', 60, 60, [0.0239, 0.4623, -4.2076], RIGHT, CV), u = o.u, v = o.v; { const g = lathe([[25.2, -0.5], [25.2, 2.6], [24.4, 3.4], [23, 3.4], [22.6, 2.9], [22.6, 0]], 36, 50); f.put(move(g, at(u, v, o.w1)), undefined, 'rubber'); } const w = dial(K, f, u, v, 22.6, (X, a, b) => { for (let k = 0; k < 60; k++) X.tick(a, b, k % 5 ? 20 : 18.4, 21.6, k * 6, k % 5 ? 0.25 : 0.6, INK); X.round(a, b, 14.8, Array.from({ length: 12 }, (_, k) => [(k + 1) * 30, String(k + 1)]), 3.2, W); X.text(a, b + 6.5, 'CIVIL', 1.6, W).text(a, b - 7, '8 DAYS', 1.6, W); }); hand(K, 'clockh', f, u, v, { L: 11, tail: 2.4, w: 2, w0: w + 0.6, prop: 'f18/i/hours', interp: [[0, 0], [12, 360]] }); hand(K, 'clockm', f, u, v, { L: 17.6, tail: 2.8, w: 1.6, w0: w + 1.2, prop: 'f18/i/minutes', interp: [[0, 0], [60, 360]] }); hand(K, 'clocks', f, u, v, { L: 19.6, tail: 5, w: 0.8, kind: 'bar', w0: w + 1.8, hub: 1.4, fill: 'yellow', prop: 'f18/i/seconds', interp: [[0, 0], [60, 360]] }); }
}
// U and V of the console panels: left (s = 1) or right (s = -1), lettering read with the nose upwards
export const flat = (s) => { const n = nrm([s * 0.174, 0.984, 0.034]), f = [0, 0, -1], v = nrm(sub(f, n.map((x) => x * dot(f, n)))); return [cross(v, n), v]; };

// ---------------------------------------------------------------------------------------------------- threat display, its keys; master modes and the large push buttons
function threats(K) {
  const f = frame(K, 'rwr', 82, 82, [0.214, 0.7292, -4.2985], RIGHT, LOW); glass(K, 'f18_rwr', f, [circle(41, 41, 36, 32)], -21.5);
  const L = K.legends['RWR CONTROL'], cap = (i, n, g, way) => K.group(`k_${n}`, [[i, g]], [glow(n), { t: 'translate', p: `f18/k/${n}`, f: -way, a: g.n }, { t: 'pick', act: [{ btn: '0', b: [{ cmd: 'property-assign', p: `f18/k/${n}`, v: 1 }] }] }]);
  for (const [i, n, s] of [[236, 'rwr_power', ['POWER']], [233, 'rwr_display', ['LIMIT', 'DISPLAY']], [234, 'rwr_special', ['SPECIAL', 'EN']], [235, 'rwr_offset', ['OFFSET', 'EN']], [232, 'rwr_bit', ['FAIL', 'BIT']]]) { const b = spin(K, L, pts(i)); L.paint(box(b.u, b.v, b.u1 - b.u0 + 1, b.v1 - b.v0 + 1), PAINT.rubber); write3(L, b.u, b.v, s, 2.1, { fill: '#9fc79a', sx: 0.9 }); cap(i, n, L, 0.0012); }
  knob(K, 'rwrint', 222, L, {}); knob(K, 'rwrmode', 223, L, { steps: true, ang: [-60, -30, 0, 30, 60] }); knob(K, 'rwrvol', 224, L, {});
  const N = K.legends['MASTER ARM'].n, D = K.legends['DISP-EMC'].n, face = (i, n, bg, s, h, fill, by, o = {}) => { const f = own(K, i, by, bg); o.draw?.(f, f.W / 2, f.H / 2); write3(f, f.W / 2, f.H / 2, s, h, { fill, sx: 0.9 }); cap(i, n, f, 0.002); };
  face(37, 'aa', PAINT.rubber, 'A/A', 3.8, '#7fe07a', N); face(40, 'ag', PAINT.rubber, 'A/G', 3.8, '#7fe07a', N); face(38, 'extgh', PAINT.rubber, ['READY', 'DISCH'], 2.8, '#ffb52e', N); face(194, 'ecmjett', '#cda11c', ['ECM', 'JETT'], 3.4, '#111213', D);
  face(39, 'emergjett', PAINT.rubber, ['EMERG', 'JETT'], 4, '#111213', N, { draw: (f, u, v) => f.paint(circle(u, v, 12.5, 24), '#cda11c') });
}

// ---------------------------------------------------------------------------------------------------- head-up display: glass between two arms, approach lights beside it
function hud(K) {
  const y0 = 1.146, y1 = 1.322, z0 = -4.212, z1 = -4.098, X0 = 0.0845, V = nrm([0, y1 - y0, z1 - z0]), H = Math.hypot(y1 - y0, z1 - z0) * 1000, f = frame(K, 'hud', X0 * 2000, H, [-X0, y0, z0], RIGHT, V), w = X0 * 2000, P = rounded([[0, 0], [w, 0], [w, H], [0, H]], [2, 2, 22, 22], 6);
  const tri = []; for (let i = 1; i + 1 < P.length; i++) tri.push(f.at(...P[0], 0), f.at(...P[i], 0), f.at(...P[i + 1], 0)); K.screens.push({ obj: 'hud-pane', P: [tri[0], tri[1], tri[2], tri[2]], n: f.n, tri });
  // arms: foot on the unit, along the lower half of the glass
  for (const s of [-1, 1]) { const x = s * (X0 + 0.0028), side = frame(K, `arm${s}`, 100, 100, [x, 0, 0], [0, 0, -s], UP), q = (z, y) => [-s * z * 1000, y * 1000], O = [[-4.228, 1.128], [-4.108, 1.128], [-4.1, 1.15], [-4.128, 1.225], [-4.147, 1.263], [-4.156, 1.263], [-4.178, 1.225], [-4.222, 1.15]].map(([z, y]) => q(z, y)), o = area(O) < 0 ? O.reverse() : O; side.put(solid(rounded(o, 4, 2), null, -2.4, 2.4, 0.6, 1), undefined, 'rubber'); side.put(solid(rounded(o, 4, 2).map(([a, b]) => [-a, b]).reverse(), null, -2.4, 2.4, 0.6, 1).P.length ? flipped(solid(rounded(o, 4, 2), null, -2.4, 2.4, 0.6, 1)) : null, undefined, 'rubber'); }
  // approach lights: too slow, on speed, too fast
  const a = frame(K, 'aoa', 24, 66, [-0.1335, 1.1455, -4.142], nrm([1, 0, 0.12]), UP); a.put(solid(box(12, 33, 24, 66, 3, 3), null, -26, 0, 1.4, 2), undefined, 'rubber'); a.put(solid(box(12, -9, 7, 22, 1, 2), null, -18, -9, 0.6, 1), undefined, 'dark');
  const v = (up) => (X, c) => { const s = up ? 1 : -1; X.line(3.2, 9 - s * 4.6, 9, 9 + s * 4.6, 2.6, c, 'round').line(14.8, 9 - s * 4.6, 9, 9 + s * 4.6, 2.6, c, 'round'); };
  light(K, 'aoa_slow', a, 12, 53, 18, 18, [], { on: '#5dff6a', off: '#1f2a20', w0: 0.1, draw: v(false) }); light(K, 'aoa_on', a, 12, 33, 18, 18, [], { on: '#ffb52e', off: '#2c261a', w0: 0.1, draw: (X, c) => X.paint(circle(9, 9, 5.6, 28), null, { stroke: c, sw: 2.4 }) }); light(K, 'aoa_fast', a, 12, 13, 18, 18, [], { on: '#ff4a34', off: '#2c1d1a', w0: 0.1, draw: v(true) });
}
const area = (P) => P.reduce((s, [a, b], i) => { const [c, d] = P[(i + 1) % P.length]; return s + a * d - c * b; }, 0);
// the same plate seen from behind (solid has no underside)
const flipped = (g) => { const o = { P: g.P.map(([a, b, c]) => [a, b, -c]), N: g.N.map(([a, b, c]) => [a, b, -c]) }; for (let i = 0; i < o.P.length; i += 3) for (const L of [o.P, o.N]) [L[i + 1], L[i + 2]] = [L[i + 2], L[i + 1]]; return o; };

export function front(K) { ufc(K); ifei(K); eyebrow(K); displays(K); dials(K); threats(K); hud(K); void add; }
