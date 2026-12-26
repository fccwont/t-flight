// Küçük Çamlıca TV-radio tower. Origin = tower axis (OSM way 722961117), 369 m, mast about 145 m. The body is two shells of
// white bands round a dark glass core, split by two vertical slots; radii scaled from Commons photos (base 22.6 m = OSM).
import { Mesh, M, lerp } from './kit.mjs';
import { tree } from './parts.mjs';
const PI = Math.PI;
export const meta = {
  id: 'camlica-kulesi', name: 'Çamlıca Kulesi', lat: 41.0177 - 147.6 / 111195, lon: 29.0665 - 80.5 / (111195 * Math.cos(41.0177 * PI / 180)), heading: 40, near: 2600, ground: 'center', flood: [0.55, 0.6, 0.72], aoDist: 40, shadowR: 215,
  confirmed: ['position, base diameter 22.6 m, height 369 m, 49 storeys (OSM)'],
  estimated: ['silhouette (radii by height), 145 m mast, band and slot layout: scaled from Commons photos', 'direction of the slots'],
  sources: ['https://www.openstreetmap.org/way/722961117', 'https://en.wikipedia.org/wiki/K%C3%BC%C3%A7%C3%BCk_%C3%87aml%C4%B1ca_TV_Radio_Tower', 'https://commons.wikimedia.org/wiki/File:%C3%87aml%C4%B1ca_TV_Tower_in_September_2025.jpg'],
};
const PR = [[-6, 11.3], [30, 11.4], [48, 13.2], [62, 14.8], [78, 14.4], [95, 11.8], [115, 10.6], [135, 11.0], [155, 14.4], [172, 18.6], [184, 19.8], [196, 18.2], [210, 13.4], [221, 8.0], [226, 5.4]];
const rad = (y) => { let i = 0; while (i < PR.length - 2 && y > PR[i + 1][0]) i++; const a = PR[Math.max(0, i - 1)][1], b = PR[i][1], c = PR[i + 1][1], d = PR[Math.min(PR.length - 1, i + 2)][1], t = Math.max(0, Math.min(1, (y - PR[i][0]) / (PR[i + 1][0] - PR[i][0]))); return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); };
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', seg = hi ? 26 : 8;
  // dark glazed core
  m.set(M.CURTAIN, 0x2a333c, 0.8, 0.28); const pr = []; for (let y = -6; y <= 226; y += hi ? 4 : 14) pr.push([rad(y) - 1.0, y]); pr.push([4.4, 226]); m.lathe(pr, hi ? 48 : 16);
  // two shells; gap = slot of about 22°; the bands of one shell sit half a storey higher
  const floor = hi ? 4.5 : 13.5;
  for (const k of [0, 1]) { const a0 = k * PI + 0.2, a1 = (k + 1) * PI - 0.2; let y = k ? 2.2 : 0;
    m.set(M.PLASTER, 0xe9e9e6, 0.75);
    while (y < 224) { const view = y > 150 && y < 212, mid = y > 44 && y < 88, open = view ? 0.42 : mid ? 0.3 : 0.07, y1 = Math.min(226, y + floor * (1 - open)), r0 = rad(y), r1 = rad(y1);
      m.set(M.METAL, view ? 0xe6e7e5 : 0xdcddda, 0.75); m.lathe([[r0 + 0.12, y], [r1 + 0.12, y1]], seg, { a0, a1 });
      if (hi) { m.lathe([[r0 - 1.0, y + 0.25], [r0 + 0.12, y]], seg, { a0, a1 }); m.lathe([[r1 + 0.12, y1], [r1 - 1.0, y1 - 0.1]], seg, { a0, a1 }); for (const a of [a0, a1]) { const s = [Math.sin(a), Math.cos(a)], q = [[s[0] * (r0 - 1), y + 0.2, s[1] * (r0 - 1)], [s[0] * (r0 + 0.12), y, s[1] * (r0 + 0.12)], [s[0] * (r1 + 0.12), y1, s[1] * (r1 + 0.12)], [s[0] * (r1 - 1), y1, s[1] * (r1 - 1)]]; m.quad(...(a === a1 ? q : q.reverse())); }
        if (view || mid) { m.set(M.METAL, 0x9b9fa1, 0.5); for (let i = 0; i <= 12; i++) { const a = lerp(a0, a1, i / 12), R = rad(y1) - 0.5; m.beam([Math.sin(a) * R, y1 - 0.2, Math.cos(a) * R], [Math.sin(a) * R, y + floor + 0.1, Math.cos(a) * R], 0.09); } } }
      y += floor; } }
  // mast: stepped steel tube with antenna rings, red / white tip
  m.set(M.METAL, 0x5a6066, 0.4); const st = [[2.6, 224, 250], [2.1, 250, 278], [1.6, 278, 305], [1.15, 305, 330], [0.8, 330, 348]]; for (const [r, a, b] of st) { m.lathe([[r, a], [r, b], [r, b], [r * 0.7, b + 0.4]], hi ? 16 : 6); if (hi) { m.set(M.METAL, 0x80868a, 0.4); for (let y = a + 3; y < b - 1; y += 4.2) for (let i = 0; i < 4; i++) { const q = i * PI / 2; m.at(Math.sin(q) * (r + 0.3), y, Math.cos(q) * (r + 0.3), q); m.box(-0.45, 0, -0.3, 0.45, 2.6, 0.18); m.home(); } m.set(M.METAL, 0x5a6066, 0.4); m.lathe([[r + 1.1, b - 0.6], [r + 1.1, b - 0.4]], 16); m.flat(Array.from({ length: 16 }, (_, i) => [Math.sin(i / 8 * PI) * (r + 1.1), Math.cos(i / 8 * PI) * (r + 1.1)]), b - 0.4); } }
  for (let k = 0; k < 5; k++) { m.set(M.METAL, k % 2 ? 0xe8e6e0 : 0xb3241c, 0.4); m.lathe([[0.42 - k * 0.05, 348 + k * 4.2], [0.38 - k * 0.05, 352.2 + k * 4.2]], 8); }
  // entrance podium and terrace
  m.set(M.CURTAIN, 0x3c4a54, 0.9, 0.3); m.lathe([[19, -5], [19, 5.2]], hi ? 48 : 16); m.set(M.CONC, 0xdcdad4, 0.6); m.lathe([[19, 5.2], [20.6, 5.2], [20.6, 5.2], [20.6, 6.1], [20.6, 6.1], [10.5, 6.6]], hi ? 48 : 16); m.set(M.PAVE, 0xa8a49a, 0.3, 0.12); const T = Array.from({ length: 36 }, (_, i) => [Math.sin(i / 18 * PI) * 34, Math.cos(i / 18 * PI) * 34]); m.extrude(T, -8, 0.15);
  for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * PI + 0.1; if (hi || i % 2) tree(m, Math.sin(a) * 31, Math.cos(a) * 31, 7 + i % 4, 2.6, i + 9, hi); }
  return m;
}
export const clear = Array.from({ length: 24 }, (_, i) => [Math.sin(i / 12 * PI) * 36, Math.cos(i / 12 * PI) * 36]);
export const lights = [{ p: [0, 369, 0], c: [1, 0.1, 0.05], s: 1.2, i: 4 }, ...[[2.6, 250], [2, 305], [8, 224], [20.5, 184], [11, 115]].flatMap(([r, y]) => [0, 1, 2].map((k) => ({ p: [Math.sin(k * 2.094) * r, y, Math.cos(k * 2.094) * r], c: [1, 0.1, 0.05], s: 0.7, i: 1.6 })))];
