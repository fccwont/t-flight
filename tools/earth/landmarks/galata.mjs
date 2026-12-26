// Galata Kulesi. Origin = centre of the tower (OSM way 23236783), round, so heading 0. OSM: height 62.59 m; Wikipedia:
// 62.59 m to the cone tip, outer diameter 16.45 m, wall 3.75 m. Heights of the bands scaled from Commons photos.
import { Mesh, M, THREE } from './kit.mjs';
import { wall, finial, GLASS } from './parts.mjs';
const PI = Math.PI, HD = 0;
export const meta = {
  id: 'galata', name: 'Galata Kulesi', lat: 41.02562 + 1.65 / 111320, lon: 28.97416 + 4.45 / (111320 * Math.cos(41.0256 * PI / 180)), heading: HD, near: 1300, ground: 'center', flood: [0.75, 0.52, 0.28], aoDist: 25,
  confirmed: ['position and round plan (OSM way 23236783)', 'height 62.59 m to the tip of the cone, outer diameter 16.45 m (OSM, Wikipedia)'],
  estimated: ['heights of the cornices, arcade, viewing gallery (42 m) and cone (46.5 m), number of openings: scaled from Commons photos', 'small window positions'],
  sources: ['https://www.openstreetmap.org/way/23236783', 'https://en.wikipedia.org/wiki/Galata_Tower', 'https://commons.wikimedia.org/wiki/Category:Galata_Tower'],
};
const RUB = [M.RUBBLE, 0xa59580, 0.75], ASH = [M.STONE, 0xb8ab95, 0.85, 0.22];
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', seg = hi ? 56 : 20, R0 = 8.22;
  const pt = (r, a, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
  // shaft: 28 facets so the deep openings are real holes; smooth normals would hide nothing at this size, so use smooth lathe + hole facets
  const rAt = (y) => R0 - 0.45 * Math.min(1, Math.max(0, y / 34));
  const N = hi ? 42 : 14, band = (y0, y1, wins, set = RUB) => { for (let i = 0; i < N; i++) { const a = i / N * 2 * PI, b = (i + 1) / N * 2 * PI, w = wins(i); m.set(...set); if (!w || !hi) { const u = a * R0, v = b * R0, P = [pt(rAt(y0), a, y0), pt(rAt(y0), b, y0), pt(rAt(y1), b, y1), pt(rAt(y1), a, y1)], n = (q) => { const l = Math.hypot(q[0], q[2]); return [q[0] / l, 0.012, q[2] / l]; }; const k = P.map((q, j) => m.v(q, n(q), j === 1 || j === 2 ? v : u, q[1])); m.I.push(k[0], k[1], k[2], k[0], k[2], k[3]); } else { const r = (rAt(y0) + rAt(y1)) / 2, A = pt(r, a, 0), B = pt(r, b, 0); wall(m, [A[0], A[2]], [B[0], B[2]], y0, y1, [{ u: Math.hypot(A[0] - B[0], A[2] - B[2]) / 2, ...w }], { hi }); } } };
  const slit = (y, h = 1.0, w = 0.5) => ({ y, w, h, d: 0.9, pane: [M.PLAIN, 0x14120f, 0.05] });
  const none = () => null, F = N / 14;
  band(-6, 5, none); 
  band(5, 10, (i) => (i % (6 * F) === 2 ? slit(7) : null)); band(10, 15.5, (i) => (i % (7 * F) === 5 ? slit(12.4, 1.1, 0.55) : null));
  band(15.5, 21, (i) => (i % (5 * F) === 1 ? slit(17.8) : null)); band(21, 26, (i) => (i % (7 * F) === 9 ? slit(23, 1, 0.6) : null));
  band(26, 30.6, (i) => (i % (2 * F) === 3 ? { y: 27.6, w: 1.0, h: 1.9, arch: true, d: 0.7, pane: [M.WIN, GLASS, 0.8], frame: [M.STONE, 0xb9ab93, 0.8], fw: 0.22 } : null));
  band(30.6, 34, (i) => (i % (2 * F) === 0 ? { y: 31.4, w: 0.8, h: 1.2, arch: true, d: 0.7, pane: [M.WIN, GLASS, 0.8], frame: [M.STONE, 0xb9ab93, 0.8], fw: 0.18 } : null));
  // brick courses telling through the rubble
  if (hi) for (const y of [9.4, 15.6, 22.2, 28.9]) { m.set(M.BRICK, 0x97806a, 0.7); m.lathe([[rAt(y) + 0.015, y], [rAt(y) + 0.015, y + 0.34]], seg); }
  // lower cornice on small corbels
  m.set(...ASH); m.lathe([[7.75, 34], [8.0, 34.35], [8.0, 34.35], [8.35, 34.6], [8.35, 34.6], [8.35, 34.95], [8.35, 34.95], [7.9, 35.15]], seg);
  if (hi) for (let i = 0; i < 70; i++) { const a = i / 70 * 2 * PI; m.at(Math.sin(a) * 8.02, 0, Math.cos(a) * 8.02, a); m.box(-0.12, 34.3, -0.2, 0.12, 34.62, 0.28); m.home(); }
  // arcade storey: 14 deep round arches with round-headed windows behind
  const A = 14, ra = 8.05, chord = 2 * ra * Math.sin(PI / A) , apo = ra;
  for (let i = 0; i < A; i++) {
    const a = i / A * 2 * PI, b = (i + 1) / A * 2 * PI; const s = hi ? 3 : 1; void chord; void apo;
    // each bay: a flat wall piece with the arch, then the recessed back wall
    const P = pt(ra, a, 0), Q = pt(ra, b, 0), L = Math.hypot(P[0] - Q[0], P[2] - Q[2]); m.set(...ASH);
    wall(m, [P[0], P[2]], [Q[0], Q[2]], 35.1, 40.9, [{ u: L / 2, y: 35.6, w: 2.55, h: 4.3, arch: true, d: 1.0, seg: 14, reveal: [M.BRICK, 0x9c6a50, 0.9], pane: hi ? null : [M.PLASTER, 0x7d6a55, 0.8], frame: [M.BRICK, 0xa9785c, 0.85], fw: 0.28 }], { hi }); void s;
    if (hi) { const P2 = pt(ra - 1.0, a, 0), Q2 = pt(ra - 1.0, b, 0), L2 = Math.hypot(P2[0] - Q2[0], P2[2] - Q2[2]); m.set(M.PLASTER, 0xa08a70, 0.95); wall(m, [P2[0], P2[2]], [Q2[0], Q2[2]], 35.1, 40.9, [{ u: L2 / 2, y: 36.0, w: 1.5, h: 3.1, arch: true, d: 0.25, pane: [M.WIN, GLASS, 1], grid: 0.5, gridCol: 0x4a4038 }], { hi }); }
    const c = pt(ra + 0.1, a, 0); if (hi) { m.set(...ASH); m.lathe([[0.32, 35.1], [0.32, 35.5], [0.32, 35.5], [0.2, 35.6], [0.2, 38.4], [0.34, 38.7]], 8, { cx: c[0], cz: c[2] }); }
  }
  // gallery corbel, floor and iron railing
  m.set(...ASH); m.lathe([[8.05, 40.9], [8.2, 41.3], [8.2, 41.3], [8.55, 41.55], [8.55, 41.55], [8.6, 41.95], [8.6, 41.95], [6.6, 42.0]], seg);
  if (hi) for (let i = 0; i < 84; i++) { const a = i / 84 * 2 * PI; m.at(Math.sin(a) * 8.2, 0, Math.cos(a) * 8.2, a); m.box(-0.13, 41.0, -0.2, 0.13, 41.5, 0.3); m.home(); }
  m.set(M.METAL, 0x2a2826, 0.3); for (const y of [42.6, 43.1]) if (hi) m.lathe([[8.45, y], [8.45, y + 0.05], [8.45, y + 0.05], [8.38, y + 0.05], [8.38, y + 0.05], [8.38, y], [8.38, y], [8.45, y]], seg);
  if (hi) for (let i = 0; i < 168; i++) { const a = i / 168 * 2 * PI, w = i % 6 ? 0.018 : 0.04, p = pt(8.42, a, 0); m.box(p[0] - w, 42, p[2] - w, p[0] + w, 43.13, p[2] + w); }
  // recessed top storey
  const B = 14, rb = 6.75; for (let i = 0; i < B; i++) { const a = (i + 0.5) / B * 2 * PI, b = (i + 1.5) / B * 2 * PI, P = pt(rb, a, 0), Q = pt(rb, b, 0), L = Math.hypot(P[0] - Q[0], P[2] - Q[2]); m.set(M.PLASTER, 0xb5a893, 1); wall(m, [P[0], P[2]], [Q[0], Q[2]], 42, 46.3, [{ u: L / 2, y: i % 7 === 3 ? 42.05 : 42.9, w: 1.5, h: i % 7 === 3 ? 3.2 : 2.4, arch: true, d: 0.3, pane: [M.WIN, GLASS, 1], grid: hi ? 0.5 : 0, gridCol: 0x4a4038, frame: [M.STONE, 0xc2b69f, 1], fw: 0.2 }], { hi }); }
  // cone: lead sheets, four small dormers
  m.set(M.LEAD, 0x8f9596, 0.55, 0.2); m.lathe([[6.7, 46.1], [7.75, 46.25], [7.75, 46.25], [7.75, 46.6], [7.75, 46.6], [6.9, 47.3], [4.55, 52.6], [2.2, 58], [0.28, 62.59]], seg);
  if (hi) for (let k = 0; k < 4; k++) { const a = k * PI / 2 + 0.4, r = 4.75; m.at(Math.sin(a) * r, 51.2, Math.cos(a) * r, a); m.set(M.LEAD, 0x868c8e, 0.5); m.box(-0.55, 0, -1.6, 0.55, 1.2, 0.62); m.quad([-0.7, 1.15, 0.75], [0, 1.75, 0.75], [0, 1.75, -1.4], [-0.7, 1.15, -1.4]); m.quad([0, 1.75, 0.75], [0.7, 1.15, 0.75], [0.7, 1.15, -1.4], [0, 1.75, -1.4]); m.tri([-0.6, 1.2, 0.63], [0.6, 1.2, 0.63], [0, 1.72, 0.63]); m.set(M.WIN, GLASS, 0.9); m.quad([-0.35, 0.15, 0.64], [0.35, 0.15, 0.64], [0.35, 1.0, 0.64], [-0.35, 1.0, 0.64]); m.home(); }
  finial(m, 0, 62.3, 0, 7.3, hi ? 10 : 5);
  // door with inscription, paved square, low wall round the base
  const da = 0.35; m.at(Math.sin(da) * 8.3, 0, Math.cos(da) * 8.3, da); m.set(M.MARBLE, 0xcfc8b8, 0.7); m.box(-1.6, -0.5, -0.8, -1.0, 3.6, 0.25); m.box(1.0, -0.5, -0.8, 1.6, 3.6, 0.25); m.box(-1.6, 3.2, -0.8, 1.6, 4.6, 0.25); m.set(M.PLAIN, 0x2a211a, 0.2); m.quad([-1, 0, 0.1], [1, 0, 0.1], [1, 3.2, 0.1], [-1, 3.2, 0.1]); m.home();
  if (hi) { const pb = 2.5; m.at(Math.sin(pb) * 8.3, 0, Math.cos(pb) * 8.3, pb); m.set(M.MARBLE, 0xd8d3c6, 0.6); m.box(-1.0, 2.2, -0.4, 1.0, 5.6, 0.12); m.home(); }
  m.set(M.PAVE, 0x8f8a80, 0.35, 0.08); const rr = []; for (let i = 0; i < 40; i++) rr.push([Math.sin(i / 40 * 2 * PI) * 11.2, Math.cos(i / 40 * 2 * PI) * 11.2]); m.extrude(rr, -5, 0.14);
  void THREE; return m;
}
export const clear = Array.from({ length: 24 }, (_, i) => [Math.sin(i / 24 * 2 * PI) * 9.5, Math.cos(i / 24 * 2 * PI) * 9.5]);
export const pad = Array.from({ length: 24 }, (_, i) => [Math.sin(i / 24 * 2 * PI) * 15, Math.cos(i / 24 * 2 * PI) * 15]);
