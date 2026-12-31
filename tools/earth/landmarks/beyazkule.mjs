// White Tower of Thessaloniki (Lefkos Pyrgos). Heights and circles from the parts drawn in OpenStreetMap; x east, z south.
import { Mesh, M } from './kit.mjs';
import { wall, flagGR, tree } from './parts.mjs';
const PI = Math.PI, LA = 40.62641 - 9.2 / 111195, LO = 22.9484 - 1.6 / (111195 * Math.cos(40.62641 * PI / 180));
export const meta = {
  id: 'beyaz-kule', name: 'Beyaz Kule', lat: LA, lon: LO, heading: 0, near: 1500, ground: 'center', flood: [0.85, 0.66, 0.42], aoDist: 16, shadowR: 45,
  confirmed: ['body 22.1 m across and 26.5 m high, parapet with 37 merlons to 29 m, turret 11.9 m across, 27.5-31 m, 28 merlons to 32 m, ring wall round the lawn (OSM)', '33.9 m high with its mast (Wikipedia)'],
  estimated: ['place of the small windows, doorway (from Commons photos)'],
  sources: ['https://www.openstreetmap.org/way/730026417', 'https://en.wikipedia.org/wiki/White_Tower_of_Thessaloniki'],
};
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', n = hi ? 48 : 16, R = 11.15, at = (i, r) => [Math.sin((i / n) * 2 * PI) * r, Math.cos((i / n) * 2 * PI) * r];
  const OLD = [M.PLASTER, 0xcdbda2, 0.9], NEW = [M.PLASTER, 0xd6c8b0, 0.9], DARK = [M.PLAIN, 0x211c18, 0.35], EDGE = [M.BRICK, 0x9c6a4c, 0.8];
  // battered foot, then the body with its small arched windows on six floors
  m.set(...OLD); m.prism([[R + 1.0, -2.5], [R + 0.85, 0.2], [R, 2.4]], n);
  for (let i = 0; i < n; i++) {
    const a = at(i, R), b = at(i + 1, R), L = Math.hypot(b[0] - a[0], b[1] - a[1]), w = [];
    if (hi) { for (let f = 0; f < 6; f++) { const y = 5.2 + f * 3.75, k = (i + f * 2) % 6; if (k === 0) w.push({ u: L / 2, y, w: f > 3 ? 0.5 : 0.62, h: f > 3 ? 0.95 : 1.35, arch: true, d: 0.55, pane: DARK, frame: EDGE, fw: 0.14 }); else if (k === 3 && f % 2) w.push({ u: L / 2, y: y + 0.4, w: 0.2, h: 0.9, d: 0.4, pane: DARK }); } }
    const cut = hi ? [2.4, 7.9, 15.2, 22.6, 25.6, 26.3] : [2.4, 26.3]; for (let q = 0; q + 1 < cut.length; q++) { m.set(...OLD); wall(m, a, b, cut[q], cut[q + 1], w.filter((v) => v.y > cut[q] && v.y < cut[q + 1]), { hi }); }
  }
  // the doorway to the north, with its slab
  if (hi) { m.set(M.STONE, 0xbfae92, 0.9, 0.25); m.box(-1.75, -1, -R - 1.05, 1.75, 4.3, -R + 0.6); m.set(M.PLAIN, 0x2a1d14, 0.5); m.box(-1.0, 0, -R - 1.1, 1.0, 2.6, -R - 1.0); m.set(M.MARBLE, 0xd8d2c4, 0.9, 0.2); m.box(-1.2, 2.75, -R - 1.12, 1.2, 3.7, -R - 1.0); }
  // parapet: slightly in front of the wall, 37 merlons; terrace behind it
  m.set(...NEW); m.prism([[R, 26.1], [R + 0.35, 26.5], [R + 0.35, 27.5], [R - 0.45, 27.5], [R - 0.45, 26.6]], n); m.set(M.PAVE, 0xb7a78c, 0.4, 0.2); m.lathe([[R - 0.4, 26.6], [5.8, 26.75]], n);
  const teeth = (k, r0, r1, y0, y1, part) => { m.set(...NEW); for (let i = 0; i < k; i++) { const c = (i / k) * 2 * PI, h = (part * PI) / k, p = (a, r) => [Math.sin(a) * r, Math.cos(a) * r], q = [p(c - h, r1), p(c + h, r1), p(c + h, r0), p(c - h, r0)]; m.walls(q, y0, y1); m.flat(q, y1); } };
  teeth(37, R - 0.45, R + 0.35, 27.5, 29, 0.58);
  // the turret
  const t = hi ? 32 : 12; m.set(...OLD); for (let i = 0; i < t; i++) { const r = 5.95, a = [Math.sin((i / t) * 2 * PI) * r, Math.cos((i / t) * 2 * PI) * r], b = [Math.sin(((i + 1) / t) * 2 * PI) * r, Math.cos(((i + 1) / t) * 2 * PI) * r], L = Math.hypot(b[0] - a[0], b[1] - a[1]); m.set(...OLD); wall(m, a, b, 26.6, 30.5, hi && i % 8 === 4 ? [{ u: L / 2, y: 26.8, w: 0.8, h: 2.0, arch: true, d: 0.5, pane: DARK, frame: EDGE, fw: 0.14 }] : hi && i % 4 === 2 ? [{ u: L / 2, y: 28.3, w: 0.45, h: 0.9, arch: true, d: 0.45, pane: DARK }] : [], { hi }); }
  m.set(...NEW); m.prism([[5.95, 30.3], [6.3, 30.6], [6.3, 31], [5.6, 31], [5.6, 30.6]], t); m.set(M.PAVE, 0xb7a78c, 0.4, 0.2); m.lathe([[5.6, 30.6], [0.01, 30.8]], t); teeth(28, 5.6, 6.3, 31, 32, 0.6);
  flagGR(m, 0, 30.8, 0, 7, 2.2, 0.5, hi);
  // lawn with its low ring wall and the paved way to the door
  const g = hi ? 8 : 8, O = Array.from({ length: g }, (_, i) => { const a = ((i + 0.5) / g) * 2 * PI; return [Math.sin(a) * 26.6 - 1.9, Math.cos(a) * 26.6 - 4.5]; }); m.set(M.GRASS, [0.075, 0.12, 0.035], 0.05); m.flat(O, 0.12);
  m.set(M.STONE, 0xc2b196, 0.6, 0.25); for (let i = 0; i < g; i++) { const a = O[i], b = O[(i + 1) % g], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (c[1] < -26) continue; m.at(c[0], 0, c[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])); m.box(-L / 2, -1.5, -0.3, L / 2, 1.0, 0.3); m.home(); }
  m.set(M.PAVE, 0xb9ae9c, 0.3, 0.2); m.quad([-3, 0.16, -11.5], [3, 0.16, -11.5], [5, 0.16, -30], [-7, 0.16, -30]); m.set(M.PAVE, 0xb0a48f, 0.3, 0.2); m.lathe([[14.6, 0.17], [11.5, 0.2]], hi ? 40 : 12);
  if (hi) for (const [x, z, h, r] of [[-20, 6, 5, 2.2], [17, 8, 6, 2.4], [15, -14, 5.5, 2.2]]) tree(m, x, z, h, r, Math.round(x + 40), true);
  return m;
}
export const clear = [[-14, -13], [13, -13], [13, 13], [-14, 13]];
