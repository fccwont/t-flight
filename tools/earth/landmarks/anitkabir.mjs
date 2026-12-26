// Anıtkabir (Ankara). Model frame of the plan: heading 52.3° (axis of the ceremonial square -> mausoleum), OSM plan
// coordinates in metres from 39.92506, 32.83695; the origin is moved to (5, -35) so that the levelled ground is centred.
import { Mesh, M } from './kit.mjs';
import { wall, block, row, flag, tree, LEADC } from './parts.mjs';
const PI = Math.PI, HD = 52.3, A = HD * PI / 180, OX = 5, OZ = -35;
const E = Math.cos(A) * OX - Math.sin(A) * OZ, S = Math.sin(A) * OX + Math.cos(A) * OZ;
export const meta = {
  id: 'anitkabir', name: 'Anıtkabir', lat: 39.92506 - S / 111195, lon: 32.83695 + E / (111195 * Math.cos(39.925 * PI / 180)), heading: HD, near: 1700, noRoads: true, flat: { width: 150, length: 250, blend: 70 }, flats: [{ x: -200, z: 39, width: 230, length: 60, blend: 60 }],
  flood: [0.7, 0.58, 0.4], aoDist: 25, shadowR: 215,
  confirmed: ['plan of the mausoleum, its 8 + 14 columns per side, corner piers, hall, colonnades, ten towers, square, road of lions, flagpole (OSM)', 'columns 14.4 m, square 129 x 84 m, 42 steps, 24 lions, road of lions 262 m (Wikipedia)', 'colonnade wings 9.5 m, flagpole about 30 m (OSM)'],
  estimated: ['entablature and cornice 3.4 m, step size 0.16 m, tower roofs, pillar pitch of the wings (from Commons photos)', 'lions and statue groups are simplified', 'inscriptions are only suggested by gilt lines'],
  sources: ['https://www.openstreetmap.org/way/28241512', 'https://en.wikipedia.org/wiki/An%C4%B1tkabir', 'https://commons.wikimedia.org/wiki/Category:An%C4%B1tkabir'],
};
const TR = [M.STONE, 0xb79d72, 0.8, 0.28], TR2 = [M.STONE, 0xc7b591, 0.85, 0.3], STEP = [M.MARBLE, 0xaea392, 0.5, 0.3], DARK = [M.PLAIN, 0x1a1613, 0.25], LD = [M.LEAD, 0xa7a59c, 0.3, 0.3];
export function build(lod) {
  const m = new Mesh(), hi = lod === 'near', o = { hi }, CX = 4.75;
  // ---- square
  m.set(M.PAVE, 0xb3a68f, 0.35, 0.12); const nx = hi ? 8 : 2, nz = hi ? 12 : 3; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const x0 = -36.2 + 83.2 * i / nx, x1 = -36.2 + 83.2 * (i + 1) / nx, z0 = -57.5 + 122 * j / nz, z1 = -57.5 + 122 * (j + 1) / nz; m.quad([x0, 0.05, z1], [x1, 0.05, z1], [x1, 0.05, z0], [x0, 0.05, z0]); }
  if (hi) for (let i = 0; i < 11; i++) for (let j = 0; j < 17; j++) { // rug patterns in dark / red travertine
    const x = -36 + 82.8 * (i + 0.5) / 11, z = -42 + 105 * (j + 0.5) / 17, c = (i + j) % 2 ? 0x7d6350 : 0x8a7560, y = 0.075, R = (a, b, c0, d) => m.quad([x + a, y, z + d], [x + c0, y, z + d], [x + c0, y, z + b], [x + a, y, z + b]);
    m.set(M.PAVE, c, 0.3, 0.05); R(-2.7, -2.3, 2.7, -2.0); R(-2.7, 2.0, 2.7, 2.3); R(-2.7, -2, -2.4, 2); R(2.4, -2, 2.7, 2); const D = 1.25; m.quad([x, y, z + D], [x + D * 1.3, y, z], [x, y, z - D], [x - D * 1.3, y, z]); m.set(M.PAVE, 0xb9ac95, 0.3, 0.05); const q = 0.7; m.quad([x, y + 0.02, z + q], [x + q * 1.3, y + 0.02, z], [x, y + 0.02, z - q], [x - q * 1.3, y + 0.02, z]); }
  m.set(M.PAVE, 0xa79a84, 0.3, 0.12); m.quad([-62, 0.02, 90], [72, 0.02, 90], [72, 0.02, -157], [-62, 0.02, -157]);
  // ---- great stairs: 42 steps, side walls with the bronze bowls
  const NS = 42, SH = 0.16, H = NS * SH, zs = -46.4, dz = 19.6 / NS, W = 22; m.set(...STEP);
  if (hi) for (let i = 0; i < NS; i++) { const z = zs - i * dz, y = i * SH, w = W + 3.6 * Math.max(0, 1 - i / 22); m.quad([CX - w, y, z], [CX + w, y, z], [CX + w, y + SH, z], [CX - w, y + SH, z]); m.quad([CX - w, y + SH, z], [CX + w, y + SH, z], [CX + w, y + SH, z - dz - 0.001], [CX - w, y + SH, z - dz - 0.001]); if (w > W) for (const s of [-1, 1]) { const a = CX + s * w; const q = [[a, 0, z], [a, 0, z - dz], [a, y + SH, z - dz], [a, y + SH, z]]; m.quad(...(s > 0 ? q : q.reverse())); } } else m.quad([CX - W, 0, zs], [CX + W, 0, zs], [CX + W, H, zs - 19.6], [CX - W, H, zs - 19.6]);
  for (const s of [-1, 1]) { const xa = CX + s * W, xb = CX + s * (W + 5.2), x0 = Math.min(xa, xb), x1 = Math.max(xa, xb); m.set(...TR); block(m, [x0, -80, x1, -56.6], -1, H + 0.7, {}, o); m.set(...TR2); m.box(x0 - 0.15, H + 0.7, -80, x1 + 0.15, H + 0.95, -56.4);
    if (hi) { m.set(M.METAL, 0x2c332e, 0.3); for (const z of [-59, -64, -69]) m.lathe([[0.55, H + 0.95], [0.3, H + 1.15], [0.35, H + 1.3], [1.05, H + 1.65], [1.35, H + 2.05], [1.42, H + 2.05], [1.42, H + 2.05], [1.2, H + 1.95], [0.1, H + 1.7]], 20, { cx: (xa + xb) / 2, cz: z });
      // relief wall beside the stairs: rows of low figures
      m.set(M.STONE, 0xbfa981, 0.8, 0.25); for (let k = 0; k < 16; k++) { const z = -57.6 - k * 1.05, h = 1.5 + 0.35 * Math.sin(k * 2.7), x = xa - s * 0.06; m.box(x - 0.07, Math.max(0.9, (-46.4 - z) / 19.6 * H + 0.5), z - 0.28, x + 0.07, Math.min(H + 0.3, (-46.4 - z) / 19.6 * H + 0.5 + h), z + 0.28); } } }
  // speaker's rostrum half way
  m.set(M.MARBLE, 0xd8d3c8, 0.8, 0.2); m.box(CX - 3.3, H * 0.66, -61.4, CX + 3.3, H * 0.66 + 2.0, -59.6);
  // ---- terrace and mausoleum
  const X0 = -20.8, X1 = 30.3, Z0 = -141.8, Z1 = -80; m.set(...STEP); m.box(X0 - 4.5, H - 0.02, Z0 - 4, X1 + 4.5, H + 0.02, -66); m.set(...TR); block(m, [X0 - 4.5, Z0 - 4, X1 + 4.5, -66], -4, H + 0.02, { n: (L) => row(L, 11, 1.2, 1.2, 2, { d: 0.4 }), e: (L) => row(L, 14, 1.2, 1.2, 2, { d: 0.4 }), w: (L) => row(L, 14, 1.2, 1.2, 2, { d: 0.4 }) }, { hi, skip: 's' });
  const B = H + 0.75; m.set(...STEP); for (let k = 0; k < 5; k++) m.box(X0 - 2.0 + k * 0.38, H, Z0 - 2.0 + k * 0.38, X1 + 2.0 - k * 0.38, H + 0.15 * (k + 1), Z1 + 2.0 - k * 0.38);
  const CH = 14.4, T = B + CH; m.set(...TR);
  const pier = (x0, z0, x1, z1) => m.box(x0, B, z0, x1, T, z1, { top: false });
  for (const [x, z] of [[X0, Z0], [X1 - 4.7, Z0], [X0, Z1 - 4.2], [X1 - 4.7, Z1 - 4.2]]) pier(x, z, x + 4.7, z + 4.2);
  const F = [-12.6, -7.6, -3.2, 1.7, 7.8, 12.45, 16.9, 21.9]; // column centres along the front, from OSM
  for (const x of F) { pier(x - 0.85, Z1 - 4.1, x + 0.85, Z1); pier(x - 0.85, Z0, x + 0.85, Z0 + 4.7); }
  for (let k = 0; k < 14; k++) { const z = -87.4 - (k * (134.4 - 87.4)) / 13; pier(X0, z - 0.8, X0 + 4.8, z + 0.8); pier(X1 - 4.9, z - 0.8, X1, z + 0.8); }
  // entablature, carved cornice, flat roof
  m.set(...TR); block(m, [X0 - 0.1, Z0 - 0.1, X1 + 0.1, Z1 + 0.1], T, T + 2.5, {}, o); m.set(...TR2); for (const [d, y0, y1] of [[0.2, 0.25, 0.4], [0.3, 2.3, 2.75], [0.55, 2.75, 2.95], [0.75, 2.95, 3.4]]) m.box(X0 - d, T + y0, Z0 - d, X1 + d, T + y1, Z1 + d, { bottom: true });
  if (hi) { m.set(M.STONE, 0xa98f66, 0.8, 0.2); for (let x = X0; x < X1; x += 0.62) for (const z of [Z1 + 0.36, Z0 - 0.36]) m.box(x, T + 2.36, z - 0.08, x + 0.34, T + 2.72, z + 0.08); for (let z = Z0; z < Z1; z += 0.62) for (const x of [X1 + 0.36, X0 - 0.36]) m.box(x - 0.08, T + 2.36, z, x + 0.08, T + 2.72, z + 0.34); }
  m.set(...LD); m.box(X0 + 1, T + 3.4, Z0 + 1, X1 - 1, T + 3.7, Z1 - 1); m.set(M.LEAD, 0x9a988f, 0.2, 0.5); m.box(-13, T + 3.7, -131, 22.5, T + 4.6, -94); // low lead roof over the hall
  // coffered ceiling of the gallery (maroon panels between stone beams)
  m.set(M.PLAIN, 0x8d7450, 0.9); m.flat([[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]], T - 0.02, { down: true });
  if (hi) { const panel = (x, z, w, d) => { m.set(M.PLAIN, 0x53140f, 0.9); m.quad([x - w, T - 0.05, z - d], [x + w, T - 0.05, z - d], [x + w, T - 0.05, z + d], [x - w, T - 0.05, z + d]); m.set(M.PLAIN, 0xa57f3a, 0.9); const e = 0.12, y = T - 0.07; for (const s of [-1, 1]) { m.quad([x - w * 0.7, y, z + s * d * 0.7 - e], [x + w * 0.7, y, z + s * d * 0.7 - e], [x + w * 0.7, y, z + s * d * 0.7 + e], [x - w * 0.7, y, z + s * d * 0.7 + e]); m.quad([x + s * w * 0.7 - e, y, z - d * 0.7], [x + s * w * 0.7 + e, y, z - d * 0.7], [x + s * w * 0.7 + e, y, z + d * 0.7], [x + s * w * 0.7 - e, y, z + d * 0.7]); } }; for (let i = 0; i < 9; i++) for (const z of [-87, -138.4 + 1.2]) panel(-15.2 + i * 5.0, z, 1.9, 1.7); for (let k = 0; k < 14; k++) for (const x of [-14.5, 24]) panel(x, -92 - k * 3.2, 1.1, 1.2); }
  // hall walls: front with the portal and the gilt inscriptions, plain sides, great window at the back
  m.set(M.STONE, 0xb19669, 0.95, 0.3); wall(m, [-12.9, -89.8], [22.4, -89.8], B, T, [{ u: 12.55, y: B + 0.01, w: 2.7, h: 12.6, d: 9, pane: DARK }, { u: 17.65, y: B + 0.01, w: 4.5, h: 12.6, d: 9, pane: DARK }, { u: 23.6, y: B + 0.01, w: 3.8, h: 12.6, d: 9, pane: DARK }], o);
  wall(m, [22.4, -89.8], [22.4, -134.7], B, T, row(44.9, 7, B + 2.0, 1.7, 9, { d: 0.8, pane: [M.WIN, 0x23262a, 0.8], grid: 0.55, gridCol: 0x3b3a36 }), o); wall(m, [22.4, -134.7], [-12.9, -134.7], B, T, [{ u: 17.65, y: B + 1, w: 5.4, h: 11, d: 0.9, pane: [M.WIN, 0x2a3036, 1], grid: 0.55, gridCol: 0x44423d }], o); wall(m, [-12.9, -134.7], [-12.9, -89.8], B, T, row(44.9, 7, B + 2.0, 1.7, 9, { d: 0.8, pane: [M.WIN, 0x23262a, 0.8], grid: 0.55, gridCol: 0x3b3a36 }), o);
  if (hi) { m.set(M.METAL, [0.72, 0.5, 0.17], 1); let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (const c of [-7.4, 18.2]) for (let k = 0; k < 24; k++) { const y = B + 10.2 - k * 0.37; let x = c - 3.4 + (k === 0 ? 2.2 : 0); while (x < c + 3.4 - (k === 0 ? 2.2 : 0)) { const w = 0.2 + r() * 0.62; m.quad([x, y, -89.74], [Math.min(x + w, c + 3.4), y, -89.74], [Math.min(x + w, c + 3.4), y + 0.17, -89.74], [x, y + 0.17, -89.74]); x += w + 0.14; } }
    m.set(M.METAL, 0x5d625c, 0.9); for (let i = 0; i <= 8; i++) m.box(2.5 + i * 0.56 - 0.03, B, -96.3, 2.5 + i * 0.56 + 0.03, B + 8, -96.24); for (let j = 0; j <= 14; j++) m.box(2.5, B + j * 0.57 - 0.03, -96.3, 7, B + j * 0.57 + 0.03, -96.24); }
  // ---- towers (square, low pyramid roof with a bronze spear head)
  const tower = (x, z, doors) => { const a = 6.5, b = 6.2, h = 9.2, dr = (L) => [{ u: L / 2, y: 0.05, w: 3.0, h: 5.4, d: 1.0, pane: DARK, frame: [...TR2.slice(0, 2), 0.8], fw: 0.45 }], wn = (L) => row(L, 2, 6.6, 0.9, 1.3, { d: 0.5 }); m.set(...TR); block(m, [x - a, z - b, x + a, z + b], -3, h, Object.fromEntries(['s', 'e', 'n', 'w'].map((k) => [k, doors.includes(k) ? dr : wn])), o); m.set(...TR2); m.box(x - a - 0.15, h - 1.35, z - b - 0.15, x + a + 0.15, h - 1.2, z + b + 0.15, { bottom: true }); m.box(x - a - 0.45, h, z - b - 0.45, x + a + 0.45, h + 0.45, z + b + 0.45, { bottom: true });
    if (hi) { m.set(M.STONE, 0x9c845e, 0.8, 0.2); for (let k = 0; k < 20; k++) { const t = -a + 0.35 + k * 0.67; for (const s of [-1, 1]) { m.box(x + t - 0.14, h - 0.75, z + s * b - 0.12, x + t + 0.14, h - 0.05, z + s * b + 0.12); if (Math.abs(t) < b) m.box(x + s * a - 0.12, h - 0.75, z + t - 0.14, x + s * a + 0.12, h - 0.05, z + t + 0.14); } } }
    const y = h + 0.45, p = [[x - a - 0.3, y, z + b + 0.3], [x + a + 0.3, y, z + b + 0.3], [x + a + 0.3, y, z - b - 0.3], [x - a - 0.3, y, z - b - 0.3]]; m.set(M.LEAD, 0xa7a59c, 0.35, 0.35); for (let i = 0; i < 4; i++) m.tri(p[i], p[(i + 1) % 4], [x, y + 3.4, z]); m.set(M.METAL, 0x35463c, 0.4); m.lathe([[0.3, y + 3.2], [0.12, y + 3.6], [0.3, y + 4.1], [0.16, y + 4.9], [0.02, y + 5.7]], hi ? 8 : 4, { cx: x, cz: z }); };
  tower(-43, -16.9, 'es'); tower(-43.6, -62.3, 'es'); tower(-43, 70.5, 'en'); tower(54.3, 24.6, 'wn'); tower(53.8, 70.5, 'wn'); tower(-42.6, 24.3, 'en'); tower(53.9, -61.8, 'ws'); tower(54.3, -17.3, 'ws'); tower(-303.3, -17.3, 'se'); tower(-303.1, 27.2, 'ne');
  // ---- colonnade wings: rear wall, square pillars towards the square, low lead roof. dir: open side
  const wing = (x0, z0, x1, z1, side, openBoth = false) => { const along = side === 'e' || side === 'w' ? 'z' : 'x', L = along === 'z' ? z1 - z0 : x1 - x0, n = Math.max(2, Math.round(L / 4.1)), h = 7.0;
    m.set(M.PAVE, 0xa89b85, 0.5, 0.12); m.box(x0, 0, z0, x1, 0.32, z1); const pil = (off) => { m.set(...TR); for (let i = 0; i <= n; i++) { const t = (along === 'z' ? z0 : x0) + 0.5 + (L - 1) * i / n; if (along === 'z') m.box(off - 0.5, 0.3, t - 0.5, off + 0.5, h, t + 0.5, { top: false }); else m.box(t - 0.5, 0.3, off - 0.5, t + 0.5, h, off + 0.5, { top: false }); } };
    const f = { e: x1 - 0.55, w: x0 + 0.55, s: z1 - 0.55, n: z0 + 0.55 }[side], bk = { e: x0 + 0.55, w: x1 - 0.55, s: z0 + 0.55, n: z1 - 0.55 }[side]; pil(f); if (openBoth) pil(bk); else { m.set(...TR); const r = along === 'z' ? [bk - 0.5, z0, bk + 0.5, z1] : [x0, bk - 0.5, x1, bk + 0.5]; const wf = (l) => row(l, Math.round(l / 4.1), 2.6, 1.3, 2.6, { d: 0.4 }); block(m, r, -3, h, { [{ e: 'w', w: 'e', s: 'n', n: 's' }[side]]: l => wf(l) }, o); }
    m.set(M.PLAIN, 0x7e5a3c, 0.9); m.flat([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], h - 0.02, { down: true }); m.set(...TR); block(m, [x0, z0, x1, z1], h, h + 1.6, {}, o); m.set(...TR2); m.box(x0 - 0.35, h + 1.6, z0 - 0.35, x1 + 0.35, h + 2.0, z1 + 0.35, { bottom: true });
    if (hi) { m.set(M.STONE, 0x9c845e, 0.8, 0.2); const c = along === 'z' ? z0 : x0; for (let t = 0.3; t < L; t += 0.67) for (const q of along === 'z' ? [x0, x1] : [z0, z1]) if (along === 'z') m.box(q - 0.1, h + 0.95, c + t - 0.14, q + 0.1, h + 1.58, c + t + 0.14); else m.box(c + t - 0.14, h + 0.95, q - 0.1, c + t + 0.14, h + 1.58, q + 0.1); }
    m.set(M.LEAD, 0xa7a59c, 0.3, 0.35); const y = h + 2.0, r = 1.3; if (along === 'z') { const c = (x0 + x1) / 2; m.quad([x1 + 0.2, y, z1], [x1 + 0.2, y, z0], [c, y + r, z0], [c, y + r, z1]); m.quad([x0 - 0.2, y, z0], [x0 - 0.2, y, z1], [c, y + r, z1], [c, y + r, z0]); } else { const c = (z0 + z1) / 2; m.quad([x0, y, z1 + 0.2], [x1, y, z1 + 0.2], [x1, y + r, c], [x0, y + r, c]); m.quad([x1, y, z0 - 0.2], [x0, y, z0 - 0.2], [x0, y + r, c], [x1, y + r, c]); } };
  wing(-48.5, -56, -38, -23.2, 'e'); wing(48.6, -55.5, 59, -23.6, 'w'); wing(-48.3, 30.6, -37.5, 64.2, 'e'); wing(48.4, 30.9, 59, 64.2, 'w'); wing(-36.4, 65.4, -11, 75.6, 'n'); wing(20.6, 65.4, 47.2, 75.6, 'n'); wing(-11, 66.2, 20.6, 74.8, 'n', true);
  // İnönü's sarcophagus opposite the mausoleum
  m.set(M.MARBLE, 0xd9d4c9, 0.7, 0.2); m.box(2.9, 0, 60.2, 6.6, 1.0, 62.4); m.box(3.2, 1.0, 60.4, 6.3, 1.9, 62.2);
  // flag terrace with its steps on the city side
  m.set(...STEP); for (let k = 0; k < 9; k++) m.box(47.2, 0, -11 + k * 0.2, 60.7 - k * 1.45, 0.1 * (k + 1), 18.2 - k * 0.2); flag(m, 51.2, 0.9, 4.1, 30, 5.2, 0.35, hi);
  m.set(...TR2); m.box(49.6, 0.9, 2.5, 52.8, 2.4, 5.7);
  // ---- road of lions: 262 m, 24 lions in pairs, junipers behind
  const RZ = 4.6; m.set(M.PAVE, 0xa99d89, 0.4, 0.2); for (let k = 0; k < (hi ? 26 : 4); k++) { const n = hi ? 26 : 4, a = -311 + 261.5 * k / n, b = -311 + 261.5 * (k + 1) / n; m.quad([a, 0.05, RZ + 6.4], [b, 0.05, RZ + 6.4], [b, 0.05, RZ - 6.4], [a, 0.05, RZ - 6.4]); }
  m.set(M.GRASS, [0.06, 0.09, 0.03], 0.05); for (const s of [1, -1]) { const a = RZ + s * 6.4, b = RZ + s * 21; m.quad([-296, 0.03, Math.max(a, b)], [-50, 0.03, Math.max(a, b)], [-50, 0.03, Math.min(a, b)], [-296, 0.03, Math.min(a, b)]); m.set(...TR2); m.box(-296, 0, a - 0.2, -50, 0.35, a + 0.2); m.set(M.GRASS, [0.06, 0.09, 0.03], 0.05); }
  const blob = (x, y, z, a, b, c, n = 10) => m.grid((u, v) => { const t = u * 2 * PI, e = (v - 0.5) * PI, q = (w) => Math.sign(w) * Math.pow(Math.abs(w), 0.75); return [x + a * q(Math.sin(t)) * q(Math.cos(e)), y + b * q(Math.sin(e)), z + c * q(Math.cos(t)) * q(Math.cos(e))]; }, n, 7, { closeS: true });
  const lion = (x, z, ry) => { m.at(x, 0, z, ry); m.set(...TR2); m.box(-0.85, 0, -1.9, 0.85, 0.95, 1.9); if (hi) { m.set(M.STONE, 0xc2b494, 0.8, 0.25); blob(0, 1.62, -0.35, 0.56, 0.62, 1.35, 12); blob(0, 1.55, -1.35, 0.68, 0.6, 0.5); blob(0, 2.12, 0.95, 0.62, 0.72, 0.55, 12); blob(0, 2.28, 1.42, 0.42, 0.42, 0.4); blob(0, 2.12, 1.78, 0.25, 0.22, 0.18, 8); for (const s of [-1, 1]) { blob(s * 0.4, 1.12, 1.3, 0.17, 0.18, 0.62, 8); blob(s * 0.6, 1.15, -1.1, 0.18, 0.2, 0.62, 8); blob(s * 0.34, 2.72, 1.2, 0.11, 0.13, 0.08, 6); } } else m.box(-0.5, 0.95, -1.6, 0.5, 2.3, 1.4); m.home(); };
  for (let p = 0; p < 6; p++) for (const k of [-2.6, 2.6]) for (const s of [1, -1]) lion(-278 + p * 41 + k, RZ + s * 8.4, s > 0 ? PI : 0);
  for (let i = 0; i < 24; i++) for (const s of [1, -1]) if (hi || i % 2) tree(m, -286 + i * 9.6, RZ + s * (15 + (i * 7 % 4)), 6 + (i * 5 % 4), 2.3, i + (s > 0 ? 40 : 0), hi && i % 1 === 0);
  // statue groups before the two entrance towers (three robed figures each, simplified)
  if (hi) for (const [z, r] of [[-7.5, 0], [17.4, 1]]) { m.set(...TR2); m.box(-300.8, 0, z - 2.2, -297.6, 1.5, z + 2.2); m.set(M.STONE, 0xb5a582, 0.8, 0.25); for (const [dx, d, h] of [[0.4, -1.1, 3.6], [0, 0.1, 4.0], [0.4, 1.25, 3.6]]) { const x = -299.2 + dx, zz = z + d; m.lathe([[0.62, 1.5], [0.55, 1.5 + h * 0.4], [0.5, 1.5 + h * 0.62], [0.6, 1.5 + h * 0.8], [0.22, 1.5 + h * 0.87]], 12, { cx: x, cz: zz }); blob(x, 1.5 + h * 0.94, zz, 0.27, 0.34, 0.3, 8); } void r; }
  // wood around the hill (Peace Park) close to the building
  let q = 3; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647); for (let i = 0; i < 70; i++) { const s = i % 3; const [x, z] = s === 0 ? [-57 - rnd() * 5, -150 + rnd() * 125] : s === 1 ? [68 + rnd() * 4, -150 + rnd() * 235] : [-55 + rnd() * 120, -150 - rnd() * 6]; if (hi || i % 3 === 0) tree(m, x, z, 7 + rnd() * 6, 2.6 + rnd() * 1.4, i + 90, hi); }
  void LEADC;
  for (let i = 0; i < m.P.length; i += 3) { m.P[i] -= OX; m.P[i + 2] -= OZ; }
  return m;
}
export const clear = [[-64, -158], [74, -158], [74, 92], [-64, 92], [-64, 38], [-313, 38], [-313, -28], [-64, -28]].map(([x, z]) => [x - OX, z - OZ]);
