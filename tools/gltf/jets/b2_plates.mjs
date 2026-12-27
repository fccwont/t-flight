// Placards in the cabin of the B-2A: hatches, oxygen, ejection seat warnings, equipment racks, window frames. Drawn into the free
// strip of the pedestal picture (b2_pedestal.mjs); positions in the body frame, the ones under the roof follow the lining.
import { box, rounded } from './kit.mjs';
import { WALL, AFT, CONS } from './b2_shell.mjs';
import { PW, PY } from './b2_pedestal.mjs';

const nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
export function plates(K, roof) {
  let rx = 2, ry = 648, row = 0; const put = (w, h, bg, M, draw, th = 0.7) => { if (rx + w > 458) { rx = 2; ry += row + 2; row = 0; } const F = K.face('pl', w, h, rx, ry, M); rx += w + 2; row = Math.max(row, h); if (ry + h > 752) throw new Error('no room for the placards'); F.plate(box(w / 2, h / 2, w, h, Math.min(3, h * 0.12), 2), -0.6, th, 0.3, bg, { seg: 1, shade: false }); draw(F, w, h); return F; };
  // the same picture a second time
  const again = (F, M) => { const { svg, hgt } = K; K.svg = []; K.hgt = []; const G = K.face('pl', F.W, F.H, F.rx, F.ry, M); G.plate(box(F.W / 2, F.H / 2, F.W, F.H, Math.min(3, F.H * 0.12), 2), -0.6, 0.7, 0.3, null, { seg: 1, shade: false }); K.svg = svg; K.hgt = hgt; };
  const under = (x, z, w, h) => { const y0 = roof(x, z), y1 = roof(x, z + 0.06), xl = roof(x - 0.05, z), xr = roof(x + 0.05, z), V = nrm([0, y1 - y0, 0.06]), U = nrm([0.1, xr - xl, 0]), k = 0.002; return { at: [x - (U[0] * w) / 2000 - (V[0] * h) / 2000, y0 - k - (U[1] * w) / 2000 - (V[1] * h) / 2000, z - (V[2] * h) / 2000], U, V }; };
  const pair = (w, h, bg, M, draw) => { const F = put(w, h, bg, M(-1), draw); again(F, M(1)); };
  // hatches: how to get out
  pair(128, 44, '#d8a91c', (s) => under(s * 0.55, -6.035, 128, 44), (F, w, h) => { F.paint(box(w / 2, h / 2, w - 5, h - 5, 2), null, { stroke: '#141516', sw: 1, op: 0 }); F.text(w / 2, 31, 'EMERGENCY EXIT', 8.4, { fill: '#141516', weight: 700 }); F.text(w / 2, 17.5, 'PULL HANDLE  -  PUSH HATCH OUT', 4.4, { fill: '#141516', weight: 600 }); F.text(w / 2, 9, 'DO NOT OPERATE WITH SEAT ARMED', 3, { fill: '#141516' }); });
  // wall: oxygen regulator, map light, ejection seat
  const wall = (s, z, y, w) => ({ at: [s * (WALL - 0.0125), y, z - (s < 0 ? -w : w) / 2000], U: [0, 0, s < 0 ? -1 : 1], V: [0, 1, 0] });
  pair(88, 30, '#e4e3d8', (s) => ({ at: [s * (WALL - 0.0905), 0.507, -5.34 - (s < 0 ? -0.044 : 0.044)], U: [0, 0, s < 0 ? -1 : 1], V: [0, 1, 0] }), (F, w) => { F.text(w / 2, 21, 'OXYGEN', 6.4, { fill: '#1a4f9c', weight: 700 }); F.text(w / 2, 10, '100 %  -  NORMAL  -  EMER', 3.4, { fill: '#1b1c1d' }); });
  // pedestal side, towards both seats: red warning
  pair(96, 60, '#e9e6da', (s) => ({ at: [s * (PW / 2000 + 0.0012), PY - 0.175, -5.47 - (s < 0 ? 0.048 : -0.048)], U: [0, 0, s < 0 ? 1 : -1], V: [0, 1, 0] }), (F, w, h) => { F.paint(box(w / 2, h - 11, w - 5, 16, 1), '#b3261b'); F.text(w / 2, h - 11, 'DANGER', 8.6, { fill: '#fff4ec', weight: 700 }); F.paint(rounded([[9, 12], [31, 12], [20, 33]], 2, 3), '#b3261b'); F.text(20, 18, '!', 10, { fill: '#fff4ec', weight: 700 }); F.text(62, 31, 'EJECTION SEAT', 5, { fill: '#17181a', weight: 700 }); F.text(62, 22, 'SAFETY PINS IN', 4.2, { fill: '#17181a' }); F.text(62, 14, 'WHEN ON GROUND', 4.2, { fill: '#17181a' }); });
  // console, inner side
  pair(70, 22, '#1a1c1d', (s) => ({ at: [s * (CONS.x0 - 0.0012), 0.225, -5.86 - (s < 0 ? -0.035 : 0.035)], U: [0, 0, s < 0 ? -1 : 1], V: [0, 1, 0] }), (F, w) => { F.text(w / 2, 14.6, 'CONSOLE ACCESS', 4.4, { fill: '#dfe1da' }); F.text(w / 2, 7, 'DISCONNECT W 2107 FIRST', 2.9, { fill: '#c9ccc4' }); });
  // racks on the aft bulkhead (seen when looking back)
  const rack = (x, y, d, w) => ({ at: [x + w / 2000, y, AFT - d - 0.0255], U: [-1, 0, 0], V: [0, 1, 0] }); void rack;
  // upper frame over the windscreens: two small stencils
  pair(64, 14, '#565e62', (s) => under(s * 0.46, -6.41, 64, 14), (F, w) => F.text(w / 2, 7, 'NO HAND HOLD', 5.2, { fill: '#e8e6da', weight: 600 }));
  put(110, 34, '#141618', under(0, -6.32, 110, 34), (F, w) => { F.text(w / 2, 23, 'COMPASS LIGHT  ON', 4, { fill: '#dfe1da' }); F.text(w / 2, 13, 'N 000  E 091  S 179  W 270', 4.6, { fill: '#dfe1da' }); F.text(w / 2, 5.4, 'SWUNG 04 NOV', 2.8, { fill: '#a3a8a4' }); });
  void wall;
}
