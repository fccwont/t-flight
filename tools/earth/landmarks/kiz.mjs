// Kız Kulesi (Maiden's Tower). Origin = tower axis, heading 351° (long side of the fort, OSM), y 0 = quay level.
// Plan from OSM (islet, fort, annex, octagonal gallery), heights: tower 25 m (OSM, Wikipedia); storey levels scaled from Commons photos.
import { Mesh, M } from './kit.mjs';
import { wall, row, block, finial, GLASS } from './parts.mjs';
const PI = Math.PI;
export const meta = {
  id: 'kiz-kulesi', name: 'Kız Kulesi', lat: 41.021059, lon: 29.00409, heading: 351, near: 1300, sea: 1.5, flood: [0.8, 0.56, 0.3], aoDist: 20,
  confirmed: ['position, islet outline, fort / annex / terrace plan, octagonal gallery (OSM)', 'tower 25 m, flagpole on top (OSM)'],
  estimated: ['storey levels and roofs, windows, beacon size (scaled from Commons photos taken before the 2021-23 restoration)', 'quay height 1.5 m above the sea'],
  sources: ['https://www.openstreetmap.org/way/398210643', 'https://en.wikipedia.org/wiki/Maiden%27s_Tower', 'https://commons.wikimedia.org/wiki/Category:Maiden%27s_Tower'],
};
const ISLET = [[-15.3, -24.6], [-19.3, 8.1], [-17.8, 13.6], [-15.1, 17.7], [25.2, 17], [24.4, -5.1], [33.9, -5.1], [33.6, -8.4], [23, -9.5], [16.9, -22.9], [-12.8, -25.5]];
const RUB = [M.RUBBLE, 0xb0a28c, 0.75], WHT = [M.PLASTER, 0xe4e1d8, 0.8], TIL = [M.TILE, 0x9c4a34, 0.35], IRON = [M.METAL, 0x2b2b2b, 0.3];
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', o = { hi };
  const gable = (x0, z0, x1, z1, ye, yr, axis = 'z', ov = 0.45, over = WHT) => { // gabled tile roof with eaves
    const t = 0.16; if (axis === 'z') { const c = (x0 + x1) / 2, k = (yr - ye) / ((x1 - x0) / 2), y = ye - ov * k; m.set(...TIL); m.quad([x0 - ov, y, z0 - ov], [x0 - ov, y, z1 + ov], [c, yr, z1 + ov], [c, yr, z0 - ov]); m.quad([x1 + ov, y, z1 + ov], [x1 + ov, y, z0 - ov], [c, yr, z0 - ov], [c, yr, z1 + ov]); m.set(...over); m.tri([x0, ye, z1], [x1, ye, z1], [c, yr - 0.05, z1]); m.tri([x1, ye, z0], [x0, ye, z0], [c, yr - 0.05, z0]); m.set(M.PLAIN, 0xd9d5ca, 0.6); m.quad([x0 - ov, y - t, z0 - ov], [x0 - ov, y - t, z1 + ov], [x0 - ov, y, z1 + ov], [x0 - ov, y, z0 - ov]); m.quad([x1 + ov, y - t, z1 + ov], [x1 + ov, y - t, z0 - ov], [x1 + ov, y, z0 - ov], [x1 + ov, y, z1 + ov]); m.box(x0 - ov, y - t, z0 - ov, x1 + ov, y - t + 0.01, z1 + ov, { bottom: true, top: false }); }
    else { const c = (z0 + z1) / 2, k = (yr - ye) / ((z1 - z0) / 2), y = ye - ov * k; m.set(...TIL); m.quad([x0 - ov, y, z1 + ov], [x1 + ov, y, z1 + ov], [x1 + ov, yr, c], [x0 - ov, yr, c]); m.quad([x1 + ov, y, z0 - ov], [x0 - ov, y, z0 - ov], [x0 - ov, yr, c], [x1 + ov, yr, c]); m.set(...over); m.tri([x1, ye, z1], [x1, ye, z0], [x1, yr - 0.05, c]); m.tri([x0, ye, z0], [x0, ye, z1], [x0, yr - 0.05, c]); }
  };
  // islet: quay wall, paving, rock armour
  m.set(M.CONC, 0x8a857a, 0.4); m.walls(ISLET, -6, 0); m.set(M.PAVE, 0xa39c8d, 0.45, 0.08); m.flat(ISLET, 0);
  m.set(M.PLAIN, 0x141312, 0.05); if (hi) for (let i = 0; i < 26; i++) { const z = -4.5 + i * 0.8; m.at(24.9 + (z > 0 ? (z - 0) * 0.02 : 0), -0.45, z + 0.1); m.box(-0.15, -0.35, -0.35, 0.22, 0.35, 0.35); m.home(); }
  if (hi) { m.set(M.ROCK, 0x6c675d, 0.2); let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (let i = 0; i < ISLET.length; i++) { const a = ISLET[i], b = ISLET[(i + 1) % ISLET.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (a[0] > 20 && a[1] < 0) continue; for (let u = 0.5; u < L; u += 1.3) { const t = u / L, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, l = Math.hypot(x, z), r = 0.6 + rnd() * 0.6, k = 1 + (0.3 + rnd()) / l, p = rnd() * 6; m.grid((U, V) => { const A = U * 2 * PI, E = (V - 0.5) * PI, j = 1 + 0.25 * Math.sin(A * 2 + p) * Math.cos(E * 3); return [x * k + Math.sin(A) * Math.cos(E) * r * j, -1.55 + Math.sin(E) * r * 0.75 * j, z * k + Math.cos(A) * Math.cos(E) * r * j]; }, 6, 4, { closeS: true }); } } }
  // fort (rubble, crenellated on the sea side) with its tiled inner roof
  const F = [-5.7, -15.1, 3.2, 3.1]; const small = (y) => (L) => row(L, Math.round(L / 4.4), y, 0.7, 1.1, { d: 0.5, pane: [M.WIN, GLASS, 0.9] });
  m.set(...RUB); block(m, F, -0.5, 6.4, { w: small(3.6), n: small(3.6), s: small(3.6) }, { hi, skip: '' });
  for (const [a, b] of [[[F[0], F[3]], [F[0], F[1]]], [[F[0], F[1]], [F[2], F[1]]]]) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 1.9), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L; for (let i = 0; i < n; i++) { const u = (i + 0.5) * L / n, x = a[0] + dx * u, z = a[1] + dz * u; m.set(...RUB); if (hi) { m.at(x + (dz ? 0.27 : 0), 0, z + (dx ? 0.27 : 0), dx ? 0 : PI / 2); m.box(-0.62, 6.4, -0.27, 0.62, 7.25, 0.27); m.set(...TIL); m.box(-0.7, 7.25, -0.36, 0.7, 7.35, 0.36); m.home(); } } }
  m.set(M.STONE, 0xa59a86, 0.5); m.flat([[F[0], F[1]], [F[2], F[1]], [F[2], F[3]], [F[0], F[3]]], 6.0);
  m.set(...RUB); block(m, [-3.9, -13.6, 3.2, -3.0], 6, 6.9, {}, o); gable(-3.9, -13.6, 3.2, -3.0, 6.9, 8.9, 'z', 0.4, RUB);
  // tower shaft with buttressed brown bands and iron ties
  const T = 3.15; const tw = (L) => [{ u: L / 2, y: 7.6, w: 0.55, h: 1.0, d: 0.6, pane: [M.WIN, GLASS, 0.9] }, { u: L * 0.32, y: 12.0, w: 0.6, h: 1.05, arch: true, d: 0.6, pane: [M.WIN, GLASS, 1] }];
  m.set(...RUB); block(m, [-T, -T, T, T], -0.5, 14, { s: tw, e: tw, w: tw, n: tw }, o);
  if (hi) { m.set(...IRON); for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const P = (u, y) => [nx * (T + 0.05) + nz * u, y, nz * (T + 0.05) - nx * u]; for (const y of [8.7, 9.0, 11.4, 11.7]) m.beam(P(-T - 0.05, y), P(T + 0.05, y), 0.05); for (const u of [-T, 0, T]) m.beam(P(u, 8.7), P(u, 11.7), 0.06); for (const s of [-1, 1]) { m.beam(P(s * 0.1, 9), P(s * T, 11.4), 0.035); m.beam(P(s * T, 9), P(s * 0.1, 11.4), 0.035); } } }
  // corbelled octagonal gallery: square shaft -> octagon
  const oc = (r, i) => { const a = (i + 0.5) / 8 * 2 * PI; return [Math.sin(a) * r, Math.cos(a) * r]; };
  const RG = 4.45; m.set(M.PLASTER, 0xd8d3c6, 0.9);
  const sq = (p) => { const k = T / Math.max(Math.abs(p[0]), Math.abs(p[1])); return [p[0] * Math.min(1, k), p[1] * Math.min(1, k)]; };
  for (let i = 0; i < 8; i++) { const a = oc(RG, i), b = oc(RG, i + 1), c = sq(a), d = sq(b); m.quad([c[0], 12.7, c[1]], [d[0], 12.7, d[1]], [b[0], 14.0, b[1]], [a[0], 14.0, a[1]]); m.set(M.PLASTER, 0xe2dfd6, 0.9); m.quad([a[0], 14, a[1]], [b[0], 14, b[1]], [b[0], 14.35, b[1]], [a[0], 14.35, a[1]]); }
  m.set(M.STONE, 0xb7ad9b, 0.7); m.flat(Array.from({ length: 8 }, (_, i) => oc(RG, i)), 14.35);
  const rail = (r, y, h) => { m.set(...IRON); for (let i = 0; i < 8; i++) { const a = oc(r, i), b = oc(r, i + 1); for (const q of hi ? [0.12, h * 0.75, h] : [h]) m.beam([a[0], y + q, a[1]], [b[0], y + q, b[1]], 0.03); if (hi) for (let k = 0; k < 14; k++) { const t = k / 14, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, w = k ? 0.014 : 0.035; m.box(x - w, y, z - w, x + w, y + h, z + w); } } };
  rail(RG - 0.1, 14.35, 1.0);
  // white octagonal room with tall windows, cornice
  const RR = 3.2; for (let i = 0; i < 8; i++) { const a = oc(RR, i), b = oc(RR, i + 1), L = Math.hypot(a[0] - b[0], a[1] - b[1]); m.set(...WHT); wall(m, a, b, 14.35, 18.2, [{ u: L / 2, y: i % 4 === 2 ? 14.4 : 14.9, w: 1.05, h: i % 4 === 2 ? 2.7 : 2.2, d: 0.28, pane: [M.WIN, GLASS, 1], grid: hi ? 0.52 : 0, gridCol: 0x6b5540, frame: [M.PLASTER, 0xf0eee8, 0.8], fw: 0.16 }], o); if (hi) { m.set(M.PLASTER, 0xf2f0ea, 0.9); m.beam([a[0], 14.35, a[1]], [a[0], 18.2, a[1]], 0.13); } }
  m.set(M.PLASTER, 0xf0ede5, 0.8); m.prism([[RR, 18.0], [RR + 0.3, 18.2], [RR + 0.3, 18.45], [RR + 0.1, 18.5]], 8, { a0: PI / 8 });
  // bell-shaped lead dome (octagonal), top gallery, lantern and flagpole
  m.set(M.LEAD, 0x8c9090, 0.6, 0.15); m.prism([[RR + 0.35, 18.45], [3.25, 18.75], [3.12, 19.5], [2.8, 20.35], [2.3, 21.15], [1.8, 21.75], [1.5, 22.25], [1.42, 22.6]], hi ? 16 : 8, { a0: PI / 8 });
  m.set(M.LEAD, 0x7c8080, 0.5); m.prism([[1.42, 22.6], [1.95, 22.75], [1.95, 22.9], [0.3, 22.95]], 8, { a0: PI / 8 }); rail(1.85, 22.9, 0.9);
  m.set(...WHT); m.lathe([[0.62, 22.9], [0.55, 24.1], [0.55, 24.1], [0.8, 24.2], [0.3, 25]], hi ? 12 : 6);
  m.set(M.METAL, 0xe6e6e2, 0.7); m.lathe([[0.2, 24.6], [0.11, 33.6]], 8); m.set(M.METAL, 0x4f8a70, 0.6); m.lathe([[0.12, 33.4], [0.42, 33.8], [0.5, 34.2], [0.2, 34.7], [0.28, 35.0], [0.06, 35.6], [0.02, 36.6]], hi ? 10 : 5);
  { m.set(M.FLAG, 0xffffff, 0.8); m.grid((u, v) => { const l = u * 2.7, a = Math.sin(u * 7) * 0.18 * u; return [0.12 + l, 30.2 + v * 1.8 - 0.25 * u * u, a]; }, hi ? 14 : 2, hi ? 3 : 1, { uv: (u, v) => [u * 1.5, v] }); }
  // white annex on the east side: tiled roof, triple shuttered windows, porch
  const A = [3.2, -15.2, 10.6, 3.15]; const sh = (L) => { const w = [], one = (c) => { for (const k of [-1, 0, 1]) w.push({ u: c + k * 1.45, y: 1.25, w: 0.85, h: 1.55, d: 0.2, pane: [M.WIN, GLASS, 1], grid: hi ? 0.42 : 0, gridCol: 0x5b3a25, frame: [M.PLAIN, 0x54301c, 0.7], fw: 0.17 }); }; if (L > 10) { one(L * 0.17); one(L * 0.77); w.push({ u: L * 0.48, y: 0.02, w: 1.3, h: 2.4, d: 0.3, pane: [M.PLAIN, 0x3a2216, 0.6] }); } else one(L / 2); return w; };
  m.set(...WHT); block(m, A, -0.3, 3.3, { e: sh, s: sh, n: sh }, { hi, skip: 'w' });
  if (hi) { m.set(M.PLAIN, 0x54301c, 0.7); const L = A[3] - A[1]; for (const c of [0.17, 0.77]) for (const k of [-1.45, 0, 1.45]) for (const s of [-0.78, 0.78]) { const z = A[3] - L * c - k - s * 1; if (Math.abs(k + s * 1) > 2.0 || true) m.box(A[2], 1.2, z - 0.16, A[2] + 0.06, 2.85, z + 0.16); } }
  { const ov = 0.55, ye = 3.1, yr = 5.5, x0 = A[0], x1 = A[2] + ov, z0 = A[1] - ov, z1 = A[3] + ov; m.set(...TIL); m.quad([x1, ye, z1], [x1, ye, z0], [x0, yr, z0 + 3.2], [x0, yr, z1 - 3.2]); m.tri([x0, ye, z1], [x1, ye, z1], [x0, yr, z1 - 3.2]); m.tri([x1, ye, z0], [x0, ye, z0], [x0, yr, z0 + 3.2]); m.set(M.PLAIN, 0x6a3b28, 0.5); m.box(x0, ye - 0.16, z0, x1, ye, z1, { bottom: true, top: false }); }
  { const c = A[3] - (A[3] - A[1]) * 0.48; m.set(...WHT); for (const s of [-1.35, 1.35]) m.box(A[2] + 1.35, 0, c + s - 0.13, A[2] + 1.6, 3.1, c + s + 0.13); gable(A[2] - 1, c - 1.6, A[2] + 1.8, c + 1.6, 3.1, 4.1, 'x', 0.25); }
  // terrace on the west side with glass wind screens, lamp posts, benches
  m.set(M.PAVE, 0xb0a898, 0.5, 0.06); m.box(-10.6, 0, -15.2, -5.7, 0.35, 3.1); if (hi) { m.set(...IRON); for (let z = -15; z < 3; z += 1.5) { m.beam([-10.5, 0.35, z], [-10.5, 1.45, z], 0.03); } m.beam([-10.5, 1.45, -15.1], [-10.5, 1.45, 3], 0.035); m.beam([-10.5, 0.9, -15.1], [-10.5, 0.9, 3], 0.02); }
  if (hi) for (const [x, z] of [[-14, -14], [-15, 0], [-12, 12], [4, 13], [18, 12], [19, -2], [13, -17]]) { m.set(...IRON); m.lathe([[0.12, 0], [0.06, 0.5], [0.045, 3.4]], 6, { cx: x, cz: z }); m.set(M.LAMP, 0xffc98a, 1, 0.9); m.lathe([[0.02, 3.35], [0.2, 3.5], [0.2, 3.8], [0.02, 4]], 8, { cx: x, cz: z }); }
  // white / red beacon at the north-west corner, boat landing canopy
  m.set(M.CONC, 0xe0ddd5, 0.7); m.prism([[1.45, 0], [1.45, 0.7], [1.3, 0.7], [0.85, 3.0]], 8, { cx: -12.6, cz: -21.6 }); m.set(M.CONC, 0xb1261f, 0.7); m.prism([[0.85, 3.0], [0.66, 4.1]], 8, { cx: -12.6, cz: -21.6 }); m.set(M.CONC, 0xe0ddd5, 0.7); m.prism([[0.66, 4.1], [0.45, 5.6], [0.6, 5.7], [0.6, 5.85], [0.1, 5.9]], 8, { cx: -12.6, cz: -21.6 }); m.set(M.LAMP, 0xffffff, 1, 1); m.lathe([[0.15, 5.9], [0.2, 6.5], [0.02, 6.7]], 8, { cx: -12.6, cz: -21.6 });
  void finial; return m;
}
export const clear = [[-22, -28], [36, -28], [36, 20], [-22, 20]];
export const lights = [{ p: [-12.6, 6.5, -21.6], c: [1, 1, 1], s: 0.6, i: 0.8, blink: 1 }];
