// Ayasofya (Hagia Sophia). Local frame: origin = centre of the main dome, -z = apse (true heading 123°, OSM parts).
import { Mesh, M, lerp } from './kit.mjs';
import { wall, row, block, dome, cupola, minaret, flatRoof, ringWalls, LEADC, GLASS, tree } from './parts.mjs';
const PI = Math.PI, HD = 123, A = HD * PI / 180, OX = 5.6, OZ = -8.5; // dome centre in the OSM-part frame around 41.00861, 28.98
const E = Math.cos(A) * OX - Math.sin(A) * OZ, S = Math.sin(A) * OX + Math.cos(A) * OZ;
export const meta = {
  id: 'ayasofya', name: 'Ayasofya', lat: 41.00861 - S / 111320, lon: 28.98 + E / (111320 * Math.cos(41.00861 * PI / 180)), heading: HD, near: 1500, noRoads: true, ground: 'center', flood: [0.62, 0.48, 0.30], aoDist: 30,
  confirmed: ['position, axis, plan of all parts, dome springing 40 m / top 56 m, semi-domes 39 m, buttress towers, minaret positions and 72 m height (OSM building:part)', 'dome ~31-33 m across, 55.6 m high, 40 drum windows (Wikipedia)'],
  estimated: ['window sizes / rows, buttress steps, tympanum arch, colours (from Commons photos)', 'low annexes around the church'],
  sources: ['https://www.openstreetmap.org/way/109862851', 'https://en.wikipedia.org/wiki/Hagia_Sophia', 'https://commons.wikimedia.org/wiki/Category:Exterior_of_Hagia_Sophia'],
};
const PINK = 0xc09a88, TAN = 0xbfb096, BODY = 0xa8937c, RED = 0xa65334;
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', o = { hi };
  const win = (w, h, x = {}) => ({ w, h, arch: true, d: 0.5, grid: hi ? 0.5 : 0, pane: [M.WIN, GLASS, 0.7], ...x });
  // ---- main cube 24-40 with the great relieving arches (±x tympana)
  for (const s of [1, -1]) {
    const X = 22.6 * s, a = s > 0 ? [X, 20] : [X, -20], b = s > 0 ? [X, -20] : [X, 20];
    m.set(M.PLASTER, TAN, 0.7); wall(m, a, b, 21, 40.6, [{ u: 20, y: 22.6, w: 29.5, h: 15.6, arch: 0.98, seg: 28, d: 2.2, reveal: [M.PLASTER, 0xb0603c, 0.8], pane: null }], o);
    const X2 = X - 2.2 * s, a2 = [X2, a[1]], b2 = [X2, b[1]];
    m.set(M.PLASTER, RED, 0.9); const W = [...[-10.2, -6.8, -3.4, 0, 3.4, 6.8, 10.2].map((u) => ({ u: 20 + u, y: 24.0, ...win(1.7, 3.3) })), ...[-6.4, -3.4, 0, 3.4, 6.4].map((u) => ({ u: 20 + u, y: 29.4, ...win(1.7, Math.abs(u) > 5 ? 3.0 : u ? 4.6 : 5.6) }))]; wall(m, a2, b2, 21.5, 38.6, W, o);
    m.set(M.METAL, 0x9a9c9d, 0.4); m.box(Math.min(X, X + 0.7 * s), 40.4, -20.4, Math.max(X, X + 0.7 * s), 41, 20.4);
  }
  m.set(M.PLASTER, BODY, 0.6); wall(m, [-22.6, 20.2], [22.6, 20.2], 21, 40.6, [], o); wall(m, [22.6, -19.8], [-22.6, -19.8], 21, 40.6, [], o);
  flatRoof(m, [-22.6, -19.8, 22.6, 20.2], 40.6, 0.4, 0.4);
  // ---- main dome: 40 windows between 40 fins
  dome(m, 0, 45.4, 0, 16.4, 10.4, { hi, seg: 80, fin: 5.2, lead: [M.LEAD, 0xb4b4ae, 0.55, 0.3], stone: [M.LEAD, 0x737a80, 0.5], eave: 0.7, drum: { y0: 41, r: 17.4, n: 40, w: 1.35, h: 3.2, sill: 0.6, fin: { d: 1.7, w: 0.62, h: 3.7, s: 0.9, set: [M.LEAD, 0x7b8187, 0.55] } } });
  // ---- semi-domes E/W (±z) with 5 windows, exedra conches, apse
  for (const s of [1, -1]) {
    const cz = 18.6 * s, a0 = s > 0 ? -PI / 2 : PI / 2;
    dome(m, 0, 30.2, cz, 16.0, 8.4, { hi, seg: 40, a0, a1: a0 + PI, stone: [M.PLASTER, BODY, 0.6], drum: { y0: 24.5, r: 16.6, n: 13, w: 1.8, h: 3.4, sill: 1.6 } });
    for (const q of [1, -1]) { const x = 14.1 * q, z = s > 0 ? 25.3 : -26.4, a = Math.atan2(q, s * 0.75); dome(m, x, 25.6, z, 6.3, 4.6, { hi, seg: 24, a0: a - PI * 0.62, a1: a + PI * 0.62, stone: [M.PLASTER, BODY, 0.55], drum: { y0: 20, r: 6.6, n: 8, w: 1.3, h: 2.8, sill: 1.8 } }); }
    // stepped lead shoulders between the semi-dome and the cube
    m.set(M.PLASTER, TAN, 0.6); for (const q of [1, -1]) { const r = [q > 0 ? 15.6 : -22.6, s > 0 ? 20 : -26.5, q > 0 ? 22.6 : -15.6, s > 0 ? 26.5 : -20]; block(m, r, 21, 35.5, {}, o); flatRoof(m, r, 35.5); m.set(M.PLASTER, TAN, 0.6); }
  }
  // apse: three-sided, two window rows
  { const P = [[-7.2, -38], [-6.4, -42.6], [-3.4, -45], [3.4, -45], [6.4, -42.6], [7.2, -38]]; m.set(M.PLASTER, BODY, 0.6); for (let i = 0; i + 1 < P.length; i++) { const b = P[i], a = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); wall(m, a, b, -4, 23.5, L > 4 ? [{ u: L / 2, y: 7, ...win(2.2, 5.2) }, { u: L / 2, y: 15.5, ...win(2.2, 4.6) }] : [], o); } dome(m, 0, 23.6, -38, 7.4, 5.4, { hi, seg: 20, a0: PI / 2, a1: 1.5 * PI }); m.set(M.LEAD, LEADC, 0.4); m.flat([...P, [7.2, -37], [-7.2, -37]], 23.6); }
  // ---- aisles / galleries block with lunette windows, lead roofs
  const R = [-37.6, -38.7, 37.4, 38.7];
  const sideWin = (L) => [...row(L, 9, 3.2, 1.9, 4.4, win(1.9, 4.4)), ...[0.13, 0.31, 0.5, 0.69, 0.87].flatMap((f) => [-2.3, 0, 2.3].map((d) => ({ u: L * f + d, y: 13.6, ...win(1.8, d ? 4.2 : 6.0) })))];
  m.set(M.BRICK, BODY, 0.6); block(m, R, -4, 21.4, { e: sideWin, w: sideWin, n: (L) => [...row(L, 6, 12.5, 2, 5, win(2, 5)).filter((w) => Math.abs(w.u - L / 2) > 9), ...row(L, 6, 3, 2, 4.4, win(2, 4.4)).filter((w) => Math.abs(w.u - L / 2) > 9)] }, o);
  m.set(M.LEAD, LEADC, 0.4); // sloping roofs up to the cube
  for (const s of [1, -1]) { const x0 = 37.9 * s, x1 = 22.6 * s, q = [[x0, 21.4, 39 * s], [x0, 21.4, -39 * s], [x1, 24.2, -39 * s], [x1, 24.2, 39 * s]]; m.quad(...q); }
  m.quad([-23, 23, 39], [23, 23, 39], [23, 24.2, 20], [-23, 24.2, 20]); m.quad([23, 23, -38.9], [-23, 23, -38.9], [-23, 24.2, -20], [23, 24.2, -20]);
  if (hi) for (const s of [1, -1]) for (const z of [-28.5, -14, 0, 14, 28.5]) { // barrel lunettes over the gallery windows
    const a = [37.55 * s, z + 4.4 * s], b = [37.55 * s, z - 4.4 * s]; m.set(M.BRICK, BODY, 0.6); wall(m, a, b, 19.4, 21, [], { hi, top: (L) => Array.from({ length: 13 }, (_, i) => [L - L * i / 12, 20.2 + 3.6 * Math.sin(i / 12 * PI)]) }); m.set(M.LEAD, LEADC, 0.4); m.grid((u, v) => { const t = u * PI; return [lerp(37.9, 24, v) * s, 20.4 + 3.65 * Math.sin(t), z + Math.cos(t) * 4.6 * -s]; }, 12, 1, { flip: true }); }
  // ---- buttress towers (4): stepped, sloping middle, rounded stair turret with a rosette
  for (const s of [1, -1]) for (const z of [-15, 15.2]) {
    const hw = 3.7, x0 = 22.4, x1 = 36.6; const r = (a, b) => (s > 0 ? [a, z - hw, b, z + hw] : [-b, z - hw, -a, z + hw]);
    const slit = (L) => (hi ? [{ u: L * 0.5, y: 25, w: 0.35, h: 1.4, d: 0.5 }, { u: L * 0.42, y: 29.5, w: 0.35, h: 1.4, d: 0.5 }, { u: L * 0.55, y: 34, w: 0.35, h: 1.4, d: 0.5 }] : []);
    m.set(M.PLASTER, PINK, 0.75); block(m, r(27.5, x1), 10, 36.8, s > 0 ? { e: slit, n: slit, s: slit } : { w: slit, n: slit, s: slit }, o); m.set(M.PLASTER, TAN, 0.7); block(m, r(x0, 27.5), 20, 38.6, {}, o);
    flatRoof(m, r(27.2, x1), 36.8, 0.35, 0.3); flatRoof(m, r(x0, 27.5), 38.6, 0.3, 0.3);
    // turret
    const tr = r(29.2, x1 - 0.2), za = z - 2.5, zb = z + 2.5; m.set(M.PLASTER, 0xc7b7a4, 0.8);
    const top = (L) => Array.from({ length: 13 }, (_, i) => [L / 2 + L / 2 * Math.cos(i / 12 * PI), 40.4 + L / 2 * Math.sin(i / 12 * PI)]);
    for (const [xx, d] of [[tr[2], 1], [tr[0], -1]]) wall(m, d > 0 ? [xx, zb] : [xx, za], d > 0 ? [xx, za] : [xx, zb], 36.8, 40.4, hi && d === s ? [{ u: 2.5, y: 37.6, w: 0.35, h: 1.6, d: 0.4 }] : [], { hi, top });
    wall(m, [tr[0], zb], [tr[2], zb], 36.8, 40.4, [], o); wall(m, [tr[2], za], [tr[0], za], 36.8, 40.4, [], o);
    m.set(M.LEAD, LEADC, 0.5); m.grid((u, v) => { const t = u * PI; return [lerp(tr[0] - 0.2, tr[2] + 0.2, v), 40.4 + 2.62 * Math.sin(t), z + Math.cos(t) * 2.62]; }, 12, 1, { flip: false });
    if (hi) { const xx = (s > 0 ? tr[2] : tr[0]) + 0.03 * s; m.set(M.PLASTER, 0x8d8478, 0.7); for (let k = 0; k < 8; k++) { const a = k / 8 * 2 * PI, c = [Math.cos(a), Math.sin(a)]; m.beam([xx, 40.5 + c[1] * 0.35, z + c[0] * 0.35], [xx, 40.5 + c[1] * 1.4, z + c[0] * 1.4], 0.09); const b = (k + 1) / 8 * 2 * PI; m.beam([xx, 40.5 + Math.sin(a) * 1.5, z + Math.cos(a) * 1.5], [xx, 40.5 + Math.sin(b) * 1.5, z + Math.cos(b) * 1.5], 0.1); } }
  }
  // ---- narthex, exonarthex, west flying buttresses
  m.set(M.BRICK, 0xa9907a, 0.6); block(m, [-37.6, 38.7, 36.4, 49.7], -4, 20.5, { s: (L) => row(L, 7, 13.5, 3.0, 5.0, win(3, 5)) }, { hi, skip: 'n' }); m.set(M.LEAD, LEADC, 0.4); m.quad([-38, 20.5, 50.1], [36.8, 20.5, 50.1], [36.8, 24, 38.5], [-38, 24, 38.5]);
  m.set(M.BRICK, 0xa9907a, 0.6); block(m, [-35.8, 49.7, 29.2, 57.2], -4, 9, { s: (L) => [...row(L, 9, 4.6, 1.8, 2.8, win(1.8, 2.8)), { u: L / 2, y: -1, w: 2.6, h: 4.6, arch: 0.6, d: 0.8, pane: [M.PLAIN, 0x2c1f17, 0.5] }].filter((w, i, a) => i === a.length - 1 || Math.abs(w.u - L / 2) > 2) }, { hi, skip: 'n' }); m.set(M.LEAD, LEADC, 0.4); m.quad([-36.2, 9, 57.6], [29.6, 9, 57.6], [29.6, 11, 49.6], [-36.2, 11, 49.6]);
  for (const x of [-27.2, -12.4, -5.2, 2.2, 9.2, 23.2]) { m.set(M.STONE, 0xb0a48f, 0.6); block(m, [x - 1.25, 56.6, x + 1.25, 61.5], -4, 11.5, {}, o); m.quad([x - 1.25, 11.5, 61.5], [x + 1.25, 11.5, 61.5], [x + 1.25, 17.5, 49.8], [x - 1.25, 17.5, 49.8]); m.quad([x + 1.25, 9, 61.5], [x + 1.25, 9, 49.8], [x + 1.25, 17.5, 49.8], [x + 1.25, 11.5, 61.5]); m.quad([x - 1.25, 9, 49.8], [x - 1.25, 9, 61.5], [x - 1.25, 11.5, 61.5], [x - 1.25, 17.5, 49.8]); }
  // ---- annexes with OSM footprints (heights estimated)
  const ann = [[36.4, -38.7, 47.8, -26.2, 9], [37.4, -19.3, 47.8, -9.2, 11], [36.4, -2.2, 48.4, 6.2, 9], [36.4, 11.3, 50.2, 19.6, 10], [-55.5, -20.8, -37.6, -10.4, 10], [-50.2, 6.9, -37.6, 21.8, 9], [-47.4, -10.5, -37.6, 4, 7], [-22.2, -51, -7.2, -38.4, 12], [-49.8, 33.6, -37.6, 40.4, 9]];
  for (const [x0, z0, x1, z1, h] of ann) { m.set(M.PLASTER, 0xb7a68e, 0.45); const f = (L) => row(L, Math.max(1, Math.round(L / 4.5)), h * 0.42, 1.5, 2.8, win(1.5, 2.8)); block(m, [x0, z0, x1, z1], -4, h, { s: f, e: f, n: f, w: f }, o); m.set(M.LEAD, LEADC, 0.35); const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, e = 0.4, T = [cx, h + 2.6, cz], C = [[x0 - e, h, z1 + e], [x1 + e, h, z1 + e], [x1 + e, h, z0 - e], [x0 - e, h, z0 - e]]; for (let i = 0; i < 4; i++) m.tri(C[i], C[(i + 1) % 4], T); }
  // baptistery (tomb of Mustafa I and Ibrahim) + royal tombs with their real positions
  const turbe = (x, z, r, y1, h, st = 0xc4bcab, n = 8) => { m.set(M.MARBLE, st, 0.55); const P = Array.from({ length: n }, (_, i) => { const a = (i + 0.5) / n * 2 * PI; return [x + Math.sin(a) * r * 1.12, z + Math.cos(a) * r * 1.12]; }); for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); wall(m, a, b, -4, y1, [...row(L, 2, 1.2, 1.1, 2.2, { arch: 0, d: 0.3 }), ...row(L, 2, 6, 1.1, 2.4, { arch: true, d: 0.3 })], o); } dome(m, x, y1, z, r * 1.04, h, { hi, seg: 32, fin: 2.4, lead: [M.LEAD, 0xa9acab, 0.5] }); };
  turbe(54, 27.5, 7.2, 9.5, 6, 0xb29a80); turbe(75.2, -12.9, 8.6, 14, 6, 0xc4bcab); turbe(81.8, -33.9, 8.5, 15, 7, 0xc9c2b2, 6); turbe(88.6, 5, 8.5, 15, 7, 0xc9c2b2); turbe(77.7, 15.3, 4, 8, 3.2, 0xbdb39f);
  cupola(m, 47, 42, 2.8, 0, 5.2, 2, { hi, stone: [M.PLASTER, 0x8d4a3c, 0.5] }); // muvakkithane / fountain pavilion
  // ---- minarets: SW + NW (Selim II, thick), SE brick (Fatih), NE (Bayezid)
  minaret(m, { x: 32.95, z: 53.4, r: 2.15, base: 31, rb: 4.1, square: true, H: 72, balc: [50.5], cone: 12.5 }, hi);
  minaret(m, { x: -39.6, z: 53.4, r: 2.15, base: 31, rb: 4.1, square: true, H: 72, balc: [50.5], cone: 12.5 }, hi);
  minaret(m, { x: 33.1, z: -43.4, r: 1.6, base: 21, rb: 3.6, H: 72, balc: [50.5], cone: 12, stone: [M.BRICK, 0xa06a50, 0.75], flute: 0 }, hi);
  minaret(m, { x: -39.5, z: -52.8, r: 1.5, base: 27, rb: 3.0, H: 72, balc: [50.5], cone: 12 }, hi);
  // courtyard paving + garden trees
  m.set(M.PAVE, 0x9a948a, 0.25, 0.12); m.flat(clear, 0.12);
  if (hi) for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 62 + (i * 37 % 26), x = Math.cos(a) * r, z = Math.sin(a) * r * 0.95; if (x > 44 && z < 40 && z > -46) continue; if (z > 45 && Math.abs(x) < 45) continue; tree(m, x, z, 8 + (i * 13 % 5), 3.4 + (i % 3) * 0.5, i + 1); }
  return m;
}
void ringWalls;
export const clear = [[-62, -66], [36, -66], [100, -50], [104, 22], [62, 48], [44, 68], [-46, 68], [-62, 40]];
