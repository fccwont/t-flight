// Sultanahmet Camii (Blue Mosque). Local frame: origin = centre of the main dome, -z = qibla (true heading 133.9°, from the
// four hall minarets in OSM). OSM gives plan positions; its part heights (dome 62 m) are too tall against the photos, so
// the mass is scaled to the published 43 m dome height; minarets keep 64 m.
import { Mesh, M, lerp } from './kit.mjs';
import { wall, row, block, dome, cupola, minaret, finial, LEADC, GLASS, tree } from './parts.mjs';
const PI = Math.PI, HD = 133.9, a128 = 128 * PI / 180, OX = 8.9, OZ = -15.3;
const E = Math.cos(a128) * OX - Math.sin(a128) * OZ, S = Math.sin(a128) * OX + Math.cos(a128) * OZ;
export const meta = {
  id: 'sultanahmet', name: 'Sultanahmet Camii', lat: 41.0054 - S / 111320, lon: 28.9768 + E / (111320 * Math.cos(41.0054 * PI / 180)), heading: HD, near: 1500, noRoads: true, ground: 'center', flood: [0.62, 0.52, 0.36], aoDist: 30,
  confirmed: ['position, axis, plan of domes / semi-domes / turrets / courtyard, six minaret positions, 64 m hall minarets, 54 m courtyard minarets (OSM building:part)', 'dome 23.5 m across, 43 m high inside (Wikipedia)'],
  estimated: ['outer heights of the dome cascade (scaled to 43 m)', 'window rows, galleries, courtyard arcades (from Commons photos)'],
  sources: ['https://www.openstreetmap.org/?mlat=41.0054&mlon=28.9768#map=19/41.0054/28.9768', 'https://en.wikipedia.org/wiki/Blue_Mosque,_Istanbul', 'https://commons.wikimedia.org/wiki/Category:Sultan_Ahmed_I_Mosque'],
};
const ST = [M.STONE, 0xc3bcaa, 0.65], LD = [M.LEAD, 0x96989a, 0.5];
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', o = { hi };
  const win = (w, h, x = {}) => ({ w, h, arch: true, d: 0.4, grid: hi && w > 1.2 ? 0.45 : 0, pane: [M.WIN, GLASS, 0.8], ...x });
  const lead = (r, y, ov = 0.35) => { m.set(...LD); m.box(r[0] - ov, y, r[1] - ov, r[2] + ov, y + 0.3, r[3] + ov, { bottom: true }); };
  // hall: lower storey 27.5 x 26.5, set back above
  const H = [-27.5, -26.5, 27.5, 26.5];
  const f3 = (L) => [...row(L, 11, 2.2, 1.7, 3.0, win(1.7, 3, { arch: 0, frame: [M.MARBLE, 0xd8d4c8, 0.6] })), ...row(L, 11, 7.4, 1.8, 3.8, win(1.8, 3.8)), ...row(L, 11, 12.8, 1.7, 3.2, win(1.7, 3.2))];
  m.set(...ST); block(m, H, -5, 17.6, { n: f3, s: f3, e: f3, w: f3 }, o); lead(H, 17.6);
  // side galleries (two arcaded storeys between the buttresses) on ±x
  for (const s of [1, -1]) {
    const x0 = 27.5 * s, x1 = 32 * s, r = s > 0 ? [x0, -21, x1, 19] : [x1, -21, x0, 19];
    m.set(...ST); const g = (L) => [...row(L, 10, 1.0, 2.9, 4.4, { arch: 1.15, d: 3.6, pane: [M.STONE, 0x8f8878, 0.8] }), ...row(L, 10, 7.0, 2.9, 4.0, { arch: 1.15, d: 3.6, pane: [M.STONE, 0x8f8878, 0.8] })];
    block(m, r, -5, 12, s > 0 ? { e: g } : { w: g }, o); m.set(...LD); const e = 0.8 * s; m.quad([x1 + e, 11.9, 19.4 * s], [x1 + e, 11.9, -21.4 * s + (s < 0 ? 0 : 0)], [x0, 13.6, -21.4 * s], [x0, 13.6, 19.4 * s]);
    for (const z of [-22.6, -1, 20.6]) { m.set(...ST); block(m, s > 0 ? [27.4, z - 1.6, 33, z + 1.6] : [-33, z - 1.6, -27.4, z + 1.6], -5, 14.5, {}, o); cupola(m, 31 * s, z, 1.5, 14.5, 16.6, 1.5, { hi }); }
  }
  // stepped second tier with big blind arches
  const T = [-20.5, -20, 20.5, 20]; m.set(...ST); block(m, T, 17.6, 22.5, { n: (L) => row(L, 9, 18.4, 1.7, 3, win(1.7, 3)), s: (L) => row(L, 9, 18.4, 1.7, 3, win(1.7, 3)), e: (L) => row(L, 9, 18.4, 1.7, 3, win(1.7, 3)), w: (L) => row(L, 9, 18.4, 1.7, 3, win(1.7, 3)) }, o); lead(T, 22.5);
  // four corner domes
  for (const x of [22, -22]) for (const z of [20.5, -20.5]) dome(m, x, 21.6, z, 4.4, 3.4, { hi, seg: 24, fin: 2.2, stone: ST, lead: LD, drum: { y0: 17.6, r: 4.7, n: 10, w: 1.1, h: 2.4, sill: 0.8 } });
  // four semi-domes, each with three exedrae
  for (let k = 0; k < 4; k++) {
    const an = k * PI / 2, dx = Math.round(Math.sin(an)), dz = Math.round(Math.cos(an)), c = 12.6;
    dome(m, dx * c, 28.2, dz * c, 11.2, 6.4, { hi, seg: 36, a0: an - PI / 2, a1: an + PI / 2, stone: ST, lead: LD, fin: 0, drum: { y0: 24, r: 11.7, n: 14, w: 1.3, h: 2.6, sill: 0.9 } });
    for (const q of [-0.95, 0, 0.95]) { const a = an + q, x = dx * c + Math.sin(a) * 11, z = dz * c + Math.cos(a) * 11; if (Math.abs(x) > 27 || Math.abs(z) > 26) continue; dome(m, x, 21.6, z, 4.6, 3.4, { hi, seg: 20, a0: a - PI * 0.6, a1: a + PI * 0.6, stone: ST, lead: LD, drum: { y0: 17.7, r: 4.9, n: 7, w: 1.1, h: 2.3, sill: 0.9 } }); }
    // the great arch step between semi-dome and drum: three receding courses
    for (let j = 0; j < 3; j++) { const hw = 13.4 - j * 1.1, t = 1.5, d0 = 11.6 - j * 0.6, y1 = 33 + j * 1.6; m.set(...ST); const r = dx ? [dx > 0 ? d0 : -d0 - t, -hw, dx > 0 ? d0 + t : -d0, hw] : [-hw, dz > 0 ? d0 : -d0 - t, hw, dz > 0 ? d0 + t : -d0]; block(m, r, 22.5, y1, {}, o); lead(r, y1, 0.2); }
  }
  m.set(...ST); block(m, [-12.4, -12.4, 12.4, 12.4], 22, 36, {}, o); lead([-12.4, -12.4, 12.4, 12.4], 36.2);
  // four octagonal weight turrets beside the drum
  for (const x of [15.4, -15.4]) for (const z of [15.4, -15.4]) { cupola(m, x, z, 2.7, 22, 35.6, 2.5, { hi, stone: ST, fin: 3.4 }); if (hi) { m.set(...ST); m.prism([[3.1, 29.2], [3.1, 29.7]], 8, { a0: PI / 8, cx: x, cz: z }); m.beam([x * 0.86, 34, z * 0.86], [x * 0.66, 36.8, z * 0.66], 0.8, 0.7); } }
  // main dome: 28 windows
  dome(m, 0, 40.6, 0, 12.6, 7.9, { hi, seg: 56, fin: 8.5, stone: ST, lead: LD, eave: 0.5, drum: { y0: 36.3, r: 13.2, n: 28, w: 1.35, h: 2.8, sill: 0.7, fin: { d: 1.0, w: 0.5, h: 3.0, s: 0.8 } } });
  // courtyard: walls with two window rows, domed portico, monumental gates, şadırvan
  const Y0 = 27, Y1 = 82, X = 31, P = 6.4; const cw = (L) => [...row(L, 11, 1.6, 1.5, 2.6, win(1.5, 2.6, { arch: 0 })), ...row(L, 11, 5.6, 1.3, 2.0, win(1.3, 2))];
  m.set(...ST); block(m, [-X, Y0, X, Y1], -5, 9.4, { s: cw, e: cw, w: cw }, { hi, skip: 'n' }); m.set(M.MARBLE, 0xb7b2a6, 0.4, 0.2); m.flat([[-X, Y0], [X, Y0], [X, Y1], [-X, Y1]], 1.0);
  const ix = X - P, iz0 = Y0 + P, iz1 = Y1 - P; m.set(...LD);
  m.box(-X - 0.3, 9.2, Y1 - P, X + 0.3, 9.5, Y1 + 0.3); m.box(-X - 0.3, 9.2, Y0, X + 0.3, 9.5, Y0 + P); m.box(-X - 0.3, 9.2, Y0 + P, -ix, 9.5, Y1 - P); m.box(ix, 9.2, Y0 + P, X + 0.3, 9.5, Y1 - P);
  const arcade = (a, b, n) => { m.set(M.MARBLE, 0xd0cbbd, 0.75); wall(m, a, b, 1, 9.3, hi ? row(Math.hypot(b[0] - a[0], b[1] - a[1]), n, 1.05, 4.7, 6.7, { arch: 1.12, d: 0.7, pane: null }) : [], o); };
  arcade([-ix, iz0], [ix, iz0], 9); arcade([ix, iz1], [-ix, iz1], 9); arcade([-ix, iz1], [-ix, iz0], 7); arcade([ix, iz0], [ix, iz1], 7);
  // (inner faces look towards the courtyard centre)
  for (let i = 0; i < 9; i++) { const x = lerp(-X + 3.3, X - 3.3, i / 8); for (const z of [Y1 - 3.2, Y0 + 3.4]) { const big = i === 4; dome(m, x, big ? 11 : 9.6, z, 2.85, big ? 2.6 : 1.9, { hi, seg: 18, fin: 1.1, lead: LD, stone: ST, ...(big ? { drum: { y0: 9.4, r: 3, n: 8, w: 0.7, h: 1.1, sill: 0.3 } } : {}) }); } }
  for (let i = 1; i < 8; i++) { const z = lerp(Y0 + 3.4, Y1 - 3.2, i / 8); for (const x of [X - 3.3, -X + 3.3]) dome(m, x, 9.6, z, 2.85, 1.9, { hi, seg: 18, fin: 1.1, lead: LD }); }
  { m.set(M.MARBLE, 0xd6d1c4, 0.8); block(m, [-4.2, Y1 - 1, 4.2, Y1 + 2.4], -5, 13.2, { s: (L) => [{ u: L / 2, y: 0.4, w: 3.2, h: 9.2, arch: 1.5, d: 1.4, pane: [M.PLAIN, 0x4a4238, 0.5] }] }, o); m.set(...LD); m.box(-4.5, 13.2, Y1 - 1.2, 4.5, 13.5, Y1 + 2.7); dome(m, 0, 13.5, Y1 + 0.6, 2.4, 2.6, { hi, seg: 18, fin: 1.6, lead: LD }); for (const s of [1, -1]) { m.set(M.MARBLE, 0xd0cbbd, 0.7); block(m, s > 0 ? [X - 0.4, 40, X + 2, 47] : [-X - 2, 40, -X + 0.4, 47], -5, 11, s > 0 ? { e: (L) => [{ u: L / 2, y: 0.4, w: 2.6, h: 7, arch: 1.4, d: 1, pane: [M.PLAIN, 0x4a4238, 0.5] }] } : { w: (L) => [{ u: L / 2, y: 0.4, w: 2.6, h: 7, arch: 1.4, d: 1, pane: [M.PLAIN, 0x4a4238, 0.5] }] }, o); } }
  if (hi) for (let k = 0; k < 6; k++) { const a = k / 6 * 2 * PI, z = 54.5; m.set(M.MARBLE, 0xdedace, 0.7); m.lathe([[0.2, 1], [0.17, 4]], 8, { cx: Math.sin(a) * 2.3, cz: z + Math.cos(a) * 2.3 }); } dome(m, 0, 4.9, 54.5, 2.5, 1.7, { hi, seg: 18, fin: 1, stone: [M.MARBLE, 0xdedace, 0.7], lead: LD, drum: { y0: 3.9, r: 2.6, n: 6, w: 1.6, h: 0.7, sill: 0.1 } });
  // steps of the courtyard gate and outer precinct wall
  m.set(M.MARBLE, 0xbdb8ac, 0.4); for (let k = 0; k < 6; k++) m.box(-6 - k * 0.4, -5, Y1 + 2.4, 6 + k * 0.4, 1 - k * 0.17, Y1 + 2.8 + k * 0.4);
  // minarets: 4 x three balconies (64 m), 2 x two balconies (54 m)
  for (const [x, z] of [[-29.6, 25], [30.6, 25], [-30.2, -28.8], [31, -29.4]]) minaret(m, { x, z, r: 1.55, base: 17, rb: 2.9, square: true, H: 66.5, balc: [28, 38, 47.5], cone: 12.5, stone: [M.STONE, 0xc6c0b0, 0.8, 0.25] }, hi);
  for (const [x, z] of [[-31, 81.8], [31.9, 81.7]]) minaret(m, { x, z, r: 1.4, base: 11, rb: 2.6, square: true, H: 56, balc: [28, 37.5], cone: 11, stone: [M.STONE, 0xc6c0b0, 0.8, 0.25] }, hi);
  m.set(M.PAVE, 0x9b968b, 0.25, 0.12); m.flat(clear, 0.1);
  if (hi) for (let i = 0; i < 20; i++) { const s = i % 2 ? 1 : -1, z = -50 + i * 7.4, x = s * (42 + (i * 7 % 6)); tree(m, x, z, 9 + (i * 5 % 5), 3.8, i + 3); }
  void finial; void LEADC;
  return m;
}
export const clear = [[-50, -52], [50, -52], [50, 94], [-50, 94]];
