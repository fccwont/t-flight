// Bursa Ulu Cami (Grand Mosque). -z = north (entrance front, 353.5°), +z = qibla wall. Plan 70.3 x 60.6 m from OSM; 20 domes
// on 5 x 4 bays; brick minarets on marble bases with onion caps (from Commons photos).
import { Mesh, M } from './kit.mjs';
import { block, row, dome, finial, toLocal, GLASS, tree } from './parts.mjs';
const PI = Math.PI, HD = 353.5, L2 = toLocal(HD), C0 = L2([1.03, 2.45]);
const W = ([e, n]) => { const p = L2([e, n]); return [p[0] - C0[0], p[1] - C0[1]]; };
export const meta = {
  id: 'bursa-ulucami', name: 'Bursa Ulu Cami', lat: 40.1839 + 2.45 / 111195, lon: 29.06187 + 1.03 / (111195 * Math.cos(40.1839 * PI / 180)), heading: HD, near: 1200, ground: 'center', noRoads: true, flood: [0.75, 0.55, 0.32], aoDist: 25,
  confirmed: ['position, outline 70 x 61 m, both minaret positions, two fountains (OSM)', '20 domes in 4 rows of 5, one glazed above the fountain, two minarets (Wikipedia)', 'brick minaret shaft, marble base, corbelled gallery, onion cap (Commons photo)'],
  estimated: ['wall height 13 m, drum and dome heights, minaret height 43 m', 'window layout (blind arch per bay with two rows of windows)', 'north portal'],
  sources: ['https://www.openstreetmap.org/way/26434413', 'https://en.wikipedia.org/wiki/Grand_Mosque_of_Bursa', 'https://commons.wikimedia.org/wiki/File:Bursa_Ulu_Camii,_Minaret.jpg'],
};
const ST = [M.STONE, 0xb09d80, 0.7, 0.2], ST2 = [M.STONE, 0xc3b397, 0.75, 0.3], LD = [M.LEAD, 0x95989a, 0.4], MB = [M.MARBLE, 0xc9c5ba, 0.8, 0.25];
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', o = { hi }, X = 35.1, Z = 30.3, H = 13;
  const bays = (n) => (L) => { const w = [], p = L / n; for (let i = 0; i < n; i++) { const c = p * (i + 0.5); w.push({ u: c, y: 1.0, w: p * 0.72, h: 10.6, arch: 1.1, d: 0.55, seg: 18, pane: null, reveal: ST2 }); } return w; };
  m.set(...ST); block(m, [-X, -Z, X, Z], -4, H, { s: bays(5), n: bays(5), e: bays(4), w: bays(4) }, o);
  const inner = (n) => (L) => { const w = [], p = (L + 1.1) / n; for (let i = 0; i < n; i++) { const c = p * (i + 0.5) - 0.55; for (const s of [-1, 1]) { w.push({ u: c + s * 2.2, y: 2.0, w: 1.5, h: 2.7, d: 0.35, pane: [M.WIN, GLASS, 0.9], grid: hi ? 0.4 : 0, gridCol: 0x3f3a33, frame: MB, fw: 0.25 }); w.push({ u: c + s * 1.9, y: 6.3, w: 1.4, h: 3.0, arch: true, d: 0.35, pane: [M.WIN, GLASS, 0.9], grid: hi ? 0.38 : 0, gridCol: 0xc9c2b2 }); } } return w; };
  if (hi) { m.set(M.STONE, 0xa99578, 0.75, 0.28); block(m, [-X + 0.55, -Z + 0.55, X - 0.55, Z - 0.55], -4, H - 0.3, { s: inner(5), n: inner(5), e: inner(4), w: inner(4) }, o); }
  m.set(...ST2); for (const [d, a, b] of [[0.15, H - 0.5, H - 0.25], [0.35, H - 0.25, H], [0.5, H, H + 0.25]]) m.box(-X - d, a, -Z - d, X + d, b, Z + d, { bottom: true });
  m.set(...LD); m.box(-X + 0.2, H + 0.25, -Z + 0.2, X - 0.2, H + 0.8, Z - 0.2);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { const x = (i - 2) * 13.6, z = (j - 1.5) * 14.7, up = i === 2 ? 1.6 : i === 1 || i === 3 ? 0.5 : 0, y0 = H + 0.7; m.set(...ST); block(m, [x - 5.9, z - 5.9, x + 5.9, z + 5.9], y0, y0 + 0.9 + up, {}, o); m.set(...LD); m.box(x - 6.1, y0 + 0.9 + up, z - 6.1, x + 6.1, y0 + 1.15 + up, z + 6.1); const glass = i === 2 && j === 1;
    dome(m, x, y0 + 3.6 + up, z, 5.25, glass ? 3.6 : 4.2, { hi, seg: 32, fin: 1.9, stone: ST, lead: glass ? [M.CURTAIN, 0x6d7f88, 0.8, 0.14] : LD, drum: { y0: y0 + 1.1 + up, r: 5.5, n: 8, w: 1.1, h: 1.5, sill: 0.5 } }); }
  // marble portals: north (main), east and west doors
  const portal = (x, z, ry, w, h) => { m.at(x, 0, z, ry); m.set(...MB); block(m, [-w, -0.6, w, 1.6], -3, h, { s: (L) => [{ u: L / 2, y: 0.05, w: w * 1.05, h: h * 0.78, arch: 1.25, d: 1.5, seg: 14, pane: [M.PLASTER, 0xa79f8e, 0.9], frame: [M.MARBLE, 0xddd9cf, 0.9, 0.2], fw: 0.3 }] }, o); m.box(-w - 0.25, h, -0.7, w + 0.25, h + 0.5, 1.85, { bottom: true }); m.set(M.PLAIN, 0x3b2416, 0.6); m.quad([-1.1, 0, 0.16], [1.1, 0, 0.16], [1.1, 3.6, 0.16], [-1.1, 3.6, 0.16]); m.home(); };
  portal(0, -Z, PI, 5.0, 15.6); portal(X, -1, PI / 2, 2.6, 8.5); portal(-X, -1, -PI / 2, 2.6, 8.5);
  // minarets: octagonal marble base, tapered lead collar, brick shaft, corbelled brick gallery, fluted onion cap
  const mina = ([x, z]) => { const seg = hi ? 32 : 10, c = { cx: x, cz: z }; m.set(...MB); m.prism([[3.35, -4], [3.35, 0.8], [3.1, 0.8], [3.1, 11.6], [3.35, 11.9], [3.35, 12.3]], 8, { a0: PI / 8, ...c }); m.set(M.MARBLE, 0xb5b0a4, 0.8, 0.2); m.prism([[3.3, 12.3], [2.45, 14.6]], hi ? 16 : 8, c); m.set(M.BRICK, 0xb39b80, 0.8); m.lathe([[2.3, 14.4], [2.15, 27.6]], seg, c);
    if (hi) for (let k = 0; k < 6; k++) { m.lathe([[2.15 + k * 0.2, 27.6 + k * 0.42], [2.15 + (k + 1) * 0.2, 27.72 + k * 0.42], [2.15 + (k + 1) * 0.2, 28.02 + k * 0.42]], seg, { ...c, flute: 0.055, fluteN: 16 + (k % 2) * 4 }); } else m.lathe([[2.15, 27.6], [3.3, 30.1]], seg, c);
    m.set(M.MARBLE, 0xd5d0c4, 0.9, 0.1); m.lathe([[3.4, 30.1], [3.5, 30.25], [3.5, 30.25], [3.5, 31.25], [3.5, 31.25], [3.3, 31.25], [3.3, 31.25], [3.3, 30.3], [3.3, 30.3], [1.5, 30.25]], seg, c); m.set(M.BRICK, 0xb8a187, 0.9); m.lathe([[1.75, 30.2], [1.68, 35.4]], seg, c); m.set(M.PLASTER, 0xcdc6b6, 0.9); m.lathe([[1.68, 35.2], [1.95, 35.5], [1.95, 35.5], [1.95, 35.9], [1.95, 35.9], [1.5, 36.1], [1.75, 36.9], [1.55, 37.8], [1.0, 38.4], [0.85, 38.8], [1.0, 39.3], [0.8, 39.9], [0.3, 40.6], [0.12, 41.2]], seg, { ...c, flute: hi ? 0.1 : 0, fluteN: 12 }); finial(m, x, 41, z, 2.2, hi ? 8 : 4);
    if (hi) { m.set(M.PLAIN, 0x15130f, 0.1); for (let k = 0; k < 4; k++) { const a = k * 1.7, y = 16.5 + k * 2.8, R = 2.33; m.at(x + Math.sin(a) * R, y, z + Math.cos(a) * R, a); m.quad([-0.12, 0, 0], [0.12, 0, 0], [0.12, 0.9, 0], [-0.12, 0.9, 0]); m.home(); } } };
  mina(W([-34, 29.7])); mina(W([30.1, 37.5]));
  // ablution fountains north of the mosque
  for (const p of [[9.2, 46.7], [-23.1, 42.3]]) { const [x, z] = W(p), c = { cx: x, cz: z }; m.set(M.MARBLE, 0xd6d2c8, 0.6, 0.15); m.prism([[2.6, 0], [2.6, 0.3], [1.7, 0.3], [1.7, 1.5], [1.2, 1.5]], 8, c); m.set(M.PLAIN, 0x4a3324, 0.7); for (let k = 0; k < 8; k++) { const a = k / 8 * 2 * PI; m.beam([x + Math.sin(a) * 3.2, 0, z + Math.cos(a) * 3.2], [x + Math.sin(a) * 3.2, 3.3, z + Math.cos(a) * 3.2], 0.09); } m.set(M.PLASTER, 0xb06a4a, 0.8); m.prism([[3.35, 3.2], [3.35, 3.9]], 8, c); m.set(...LD); m.prism([[4.1, 3.7], [3.9, 3.95], [2.4, 4.5]], 8, c); m.dome(x, 4.45, z, 2.4, 2.0, hi ? 20 : 8, hi ? 8 : 3); finial(m, x, 6.4, z, 0.9, 6); }
  m.set(M.PAVE, 0xa59d8e, 0.3, 0.1); const nx = hi ? 6 : 1; for (let i = 0; i < nx; i++) { const a = -44 + 88 * i / nx, b = -44 + 88 * (i + 1) / nx; m.quad([a, 0.08, 39], [b, 0.08, 39], [b, 0.08, -50], [a, 0.08, -50]); } m.walls([[-44, -50], [44, -50], [44, 39], [-44, 39]], -5, 0.08);
  for (const [x, z, h] of [[-12, -44, 14], [18, -41, 12], [38, -40, 11], [-39.5, 10, 9], [39.6, 20, 10]]) tree(m, x, z, h, 4.2, x + 60, hi);
  void row; return m;
}
export const clear = [[-44, -50], [44, -50], [44, 39], [-44, 39]];
