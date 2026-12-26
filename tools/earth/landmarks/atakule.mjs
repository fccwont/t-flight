// Atakule (Ankara). Origin = tower axis (OSM way 72079962), heading 0; height 125 m; pod diameter from the OSM ring (23 m).
import { Mesh, M, ccw } from './kit.mjs';
import { GLASS, toLocal } from './parts.mjs';
const PI = Math.PI, OX = 26.2, OY = 32.9;
export const meta = {
  id: 'atakule', name: 'Atakule', lat: 39.88584 + OY / 111195, lon: 32.85583 + OX / (111195 * Math.cos(39.88584 * PI / 180)), heading: 0, near: 1700, ground: 'center', flood: [0.5, 0.55, 0.65], aoDist: 40,
  confirmed: ['position, height 125 m, pod diameter 23 m, outline of the shopping centre (OSM)'],
  estimated: ['levels of the pod tiers, shaft width 8.5 m at the top and lattice pattern (measured on Commons photos)', 'height of the shopping centre 14 m and its facade'],
  sources: ['https://www.openstreetmap.org/way/72079962', 'https://en.wikipedia.org/wiki/Atakule', 'https://commons.wikimedia.org/wiki/Category:Atakule_Tower'],
};
const CO = [M.PLASTER, 0xddd5c4, 0.8], CO2 = [M.PLASTER, 0xcfc7b7, 0.9];
const MALL = [[74.7, 40.8], [3.4, -20.3], [-2.7, -23.5], [-10.2, -23.2], [-16, -20.3], [-21.1, -15.1], [-24.8, -6.3], [-28.5, 6.4], [-33.1, 29.2], [-35.5, 40.3], [-42.3, 74.9], [-32.4, 76.6], [-25.4, 71.2], [-12.3, 61.5], [-0.3, 53.9], [9.8, 49.8], [22.3, 47.7], [32.3, 46.6], [54.5, 46.8], [65, 48.6]].map(([e, n]) => toLocal(0)([e - OX, n - OY]));
export function build(lod) {
  // levels and radii measured on the level Commons photo (ref 05: pod 23 m wide, mast tip 125 m)
  const m = new Mesh(), hi = lod === 'near', seg = hi ? 64 : 20, N = 12;
  // shaft: slightly tapering smooth octagon; every second face has a dark glazed lift slot between two flat ribs, ending below the pod
  const TOP = 95.2, ap = (y) => 5.0 - 0.75 * Math.max(0, y) / TOP; // half width across flats
  const F = (i, u, y, e = 0) => { const a = i / 8 * 2 * PI, n = [Math.sin(a), Math.cos(a)], t = [n[1], -n[0]], R = ap(y) + e; return [n[0] * R + t[0] * u, y, n[1] * R + t[1] * u]; }, hw = (y) => ap(y) * Math.tan(PI / 8);
  const strip = (i, u0, u1, y0, y1, e = 0) => m.quad(F(i, u0(y0), y0, e), F(i, u1(y0), y0, e), F(i, u1(y1), y1, e), F(i, u0(y1), y1, e));
  const Y0 = 14, Y1 = 90.8, S = 0.82, D0 = -0.45, k = (v) => () => v, ys = hi ? [Y0, 33, 52, 71, Y1] : [Y0, Y1];
  for (let i = 0; i < 8; i++) {
    m.set(...CO);
    if (i % 2) { strip(i, (y) => -hw(y), hw, -8, Y0); for (let q = 0; q + 1 < ys.length; q++) strip(i, (y) => -hw(y), hw, ys[q], ys[q + 1]); strip(i, (y) => -hw(y), hw, Y1, TOP); continue; }
    strip(i, (y) => -hw(y), hw, -8, Y0); strip(i, (y) => -hw(y), hw, Y1, TOP);
    for (let q = 0; q + 1 < ys.length; q++) { strip(i, (y) => -hw(y), k(-S), ys[q], ys[q + 1]); strip(i, k(S), hw, ys[q], ys[q + 1]); }
    if (!hi) { m.set(M.CURTAIN, 0x161b21, 0.2, 0.15); strip(i, k(-S), k(S), Y0, Y1, 0); continue; }
    m.set(...CO2); // reveals of the slot
    m.quad(F(i, -S, Y0), F(i, -S, Y0, D0), F(i, -S, Y1, D0), F(i, -S, Y1)); m.quad(F(i, S, Y0, D0), F(i, S, Y0), F(i, S, Y1), F(i, S, Y1, D0)); m.quad(F(i, -S, Y1, D0), F(i, S, Y1, D0), F(i, S, Y1), F(i, -S, Y1)); m.quad(F(i, -S, Y0), F(i, S, Y0), F(i, S, Y0, D0), F(i, -S, Y0, D0));
    m.set(M.CURTAIN, 0x161b21, 0.2, 0.15); strip(i, k(-S), k(S), Y0, Y1, D0);
  }
  // lower restaurant: faceted cone, dark window band, faceted ring with a terrace
  const pol = (r) => r / Math.cos(PI / N);
  m.set(...CO); m.prism([[4.2, 94.3], [pol(6.7), 96.0], [pol(6.7), 96.0], [pol(6.7), 96.35], [pol(6.7), 96.35], [pol(6.45), 96.35]], N);
  m.set(M.CURTAIN, 0x1c242c, 0.7, 0.2); m.prism([[pol(6.45), 96.35], [pol(6.55), 98.5]], N);
  m.set(...CO); m.prism([[pol(6.5), 98.5], [pol(9.25), 99.3], [pol(9.35), 99.3], [pol(9.35), 100.35], [pol(9.35), 100.35], [pol(9.15), 100.35], [pol(9.15), 100.35], [pol(9.15), 100.0], [pol(9.15), 100.0], [4.9, 100.0]], N);
  // neck and the big round bowl
  m.set(...CO); const bowl = [[4.95, 100.0], [5.0, 100.8], [5.35, 101.35], [6.3, 101.85], [7.8, 102.25], [9.3, 102.65], [10.5, 103.15], [11.2, 103.8], [11.5, 104.6]]; m.lathe(bowl, seg);
  m.lathe([[11.5, 104.6], [11.55, 106.0], [11.55, 106.0], [11.2, 106.0]], seg);
  if (hi) { m.set(...CO2); m.lathe([[11.62, 105.2], [11.62, 105.35]], seg); m.lathe([[11.52, 105.2], [11.62, 105.2]], seg); m.lathe([[11.62, 105.35], [11.52, 105.35]], seg); }
  // glass dome: dark glazing, a pale floor belt, white triangle lattice, smooth pale cap
  const R0 = 11.25, Hd = 12.4, T1 = 1.17, D = (a) => [R0 * Math.cos(a), 106 + Hd * Math.sin(a)], LV = [0, 0.335, 0.6, 0.87, T1];
  m.set(M.CURTAIN, 0x232d37, 0.6, 0.22); const pr = [], nd = hi ? 14 : 5; for (let q = 0; q <= nd; q++) pr.push(D(q / nd * T1)); m.lathe(pr, seg);
  m.set(...CO); { const a = D(0.31), b = D(0.36); m.lathe([[a[0], a[1]], [a[0] + 0.16, a[1]], [a[0] + 0.16, a[1]], [b[0] + 0.16, b[1]], [b[0] + 0.16, b[1]], [b[0], b[1]]], seg); }
  const at = (t, a, e = 0.14) => { const [r, y] = D(t); return [Math.sin(a) * (r + e * Math.cos(t)), y + e * Math.sin(t), Math.cos(a) * (r + e * Math.cos(t))]; };
  if (hi) {
    m.set(M.METAL, 0xe4e2da, 0.9); const K = 24;
    for (let j = 0; j + 1 < LV.length; j++) for (let i = 0; i < K; i++) { const o = (j % 2) / 2, a = (i + o) / K * 2 * PI, h = PI / K, w = j < 2 ? 0.085 : 0.07; m.beam(at(LV[j], a), at(LV[j + 1], a + h), w); m.beam(at(LV[j], a), at(LV[j + 1], a - h), w); if (j) m.beam(at(LV[j], a), at(LV[j], a + 2 * h), 0.055); }
    // railings: terrace of the lower ring, maintenance gallery around the bowl
    m.set(M.METAL, 0xcfcdc6, 0.5); for (let i = 0; i < 48; i++) { const a = i / 48 * 2 * PI, x = Math.sin(a) * 9.2, z = Math.cos(a) * 9.2; m.box(x - 0.025, 100.3, z - 0.025, x + 0.025, 101.35, z + 0.025); } for (const y of [100.8, 101.3]) m.lathe([[9.24, y], [9.24, y + 0.06]], 48);
    for (let i = 0; i < 64; i++) { const a = i / 64 * 2 * PI, x = Math.sin(a) * 11.95, z = Math.cos(a) * 11.95; m.box(x - 0.02, 104.7, z - 0.02, x + 0.02, 107.4, z + 0.02); } for (const y of [104.8, 106.1, 107.35]) m.lathe([[11.97, y], [11.97, y + 0.05]], 64);
  }
  const top = D(T1); m.set(...CO); m.lathe([[top[0] + 0.25, top[1] - 0.15], [top[0] + 0.25, top[1] + 0.12], [top[0] * 0.72, top[1] + 0.55], [top[0] * 0.36, top[1] + 0.85], [0.35, top[1] + 0.98]], seg);
  m.set(M.METAL, 0xc9c9c4, 0.4); m.lathe([[0.42, top[1] + 0.9], [0.34, 121.3], [0.34, 121.3], [0.14, 121.5], [0.06, 125]], 8); if (hi) for (const y of [119.6, 120.6]) m.lathe([[0.4, y], [0.75, y + 0.05], [0.75, y + 0.05], [0.75, y + 0.15], [0.75, y + 0.15], [0.4, y + 0.2]], 12);
  m.set(M.LAMP, 0xff2a1a, 0, 0.9); m.lathe([[0.05, 125], [0.22, 125.25], [0.05, 125.5]], 8);
  // shopping centre: curved glass front, white bands, roof terrace with skylight
  const R = ccw(MALL); m.set(M.CONC, 0xb9b4a9, 0.3); m.walls(R, -12, 0.6); m.set(M.CURTAIN, 0x46545e, 0.9, 0.3); m.walls(R, 0.6, 13.4); m.set(M.CONC, 0xe4e1d9, 0.4); const off = (k) => { const n = R.length; return R.map((p, i) => { const a = R[(i + n - 1) % n], b = R[(i + 1) % n], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), q = [-u[1] / lu - v[1] / lv, u[0] / lu + v[0] / lv], l = Math.hypot(...q) || 1; return [p[0] + q[0] / l * k, p[1] + q[1] / l * k]; }); };
  const O = off(0.55); for (const y of [4.6, 9.0, 13.4]) { m.walls(O, y, y + 0.75); if (hi) { m.flat(O, y, { down: true }); m.flat(O, y + 0.75, { holes: y < 13 ? [] : [] }); } } m.set(M.PAVE, 0xa8a398, 0.2, 0.1); m.flat(R, 14.2); m.set(M.CONC, 0xe4e1d9, 0.4); m.walls(O, 14.1, 15.2); m.walls(off(0.2).reverse(), 14.1, 15.2);
  m.set(M.CURTAIN, 0x59707c, 0.8, 0.2); m.lathe([[9.5, 14.2], [9.5, 15.6], [9.5, 15.6], [5.0, 17.6]], hi ? 32 : 12); m.set(M.METAL, 0x9a9a96, 0.1); if (hi) for (const [x, z] of [[-18, 6], [-34, -22], [-44, 20], [18, -6], [-30, 34]]) { m.box(x - 2.2, 14.2, z - 1.4, x + 2.2, 16.1, z + 1.4); }
  void GLASS; return m;
}
export const clear = ccw(MALL);
export const lights = [{ p: [0, 125.4, 0], c: [1, 0.12, 0.06], s: 0.8, i: 2 }, ...[0, 1, 2, 3].map((k) => ({ p: [Math.sin(k * PI / 2) * 11.9, 107, Math.cos(k * PI / 2) * 11.9], c: [1, 0.12, 0.06], s: 0.5, i: 1 }))];
