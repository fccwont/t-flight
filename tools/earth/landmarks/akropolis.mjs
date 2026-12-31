// Acropolis of Athens: the rock with its walls, Parthenon (as it stands today, every column), Erechtheion with the porch of the
// maidens, Propylaea, temple of Nike, Beulé gate, old museum. Plan in akropolis.json (OpenStreetMap, ODbL) with the heights of the
// terrain round it; x runs along the Parthenon to the east (heading 77), z across it to the south. y = height above the sea - 149.
import fs from 'node:fs';
import { Mesh, M, lerp, clamp, smooth, ccw } from './kit.mjs';
import { wall, row, block, tree, flagGR } from './parts.mjs';
const PI = Math.PI, J = JSON.parse(fs.readFileSync(new URL('./akropolis.json', import.meta.url), 'utf8')), Q = J.plan, PA = J.parthenon, TR = J.ter;
export const meta = {
  id: 'akropolis', name: 'Akropolis', lat: 37.97153, lon: 23.72674, heading: 347, near: 2600, noRoads: true, ground: 'center', shadowR: 262,
  flood: [0.86, 0.66, 0.42], aoDist: 22,
  confirmed: ['plan of the walls, of the rock and of every building (OSM)', 'Parthenon: steps, 58 standing columns and stumps, beams, triglyphs, gable ends and what is left of the inner walls, with their heights (OSM)', 'Parthenon 69.5 x 30.9 m, columns 10.43 m; Erechtheion 22.8 x 11.6 m; Propylaea 6 + 6 Doric columns 8.8 / 8.5 m (Wikipedia)'],
  estimated: ['heights of the plateau between known points, rock face, details of capitals', 'figures of the porch are simplified; reliefs left out', 'theatres: places and outlines (OSM); Odeon 38 m radius, 32 rows, stage 35 m, front 28 m (Wikipedia); it stands some metres higher than in reality because the ground of the map is coarse there'],
  sources: ['https://www.openstreetmap.org/way/910010406', 'https://en.wikipedia.org/wiki/Parthenon', 'https://en.wikipedia.org/wiki/Erechtheion', 'https://en.wikipedia.org/wiki/Propylaia_(Acropolis_of_Athens)', 'https://en.wikipedia.org/wiki/Odeon_of_Herodes_Atticus', 'https://en.wikipedia.org/wiki/Theatre_of_Dionysus'],
};
const rnd = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return lerp(lerp(rnd(i, j), rnd(i + 1, j), a), lerp(rnd(i, j + 1), rnd(i + 1, j + 1), a), b); };
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const land = (x, z) => { const u = clamp((x - TR.x0) / TR.st, 0, TR.nx - 1.001), v = clamp((z - TR.z0) / TR.st, 0, TR.nz - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, h = TR.h, k = j * TR.nx + i; return lerp(lerp(h[k], h[k + 1], a), lerp(h[k + TR.nx], h[k + TR.nx + 1], a), b); };
// height of the plateau between known places
const KNOWN = [[-52, -20, 5.6], [-52, 20, 5.2], [-10, -20, 5.7], [-10, 21, 5.4], [30, -20, 5.6], [30, 20, 5.2], [-11, 0, 5.7], [-10, 38, 4.4], [60, 50, 2.6], [125, 50, 0.4], [126, 5, 1.2], [120, -10, 2.4], [90, -20, 2.2], [0, -80, -0.6], [-30, -88, -1.6], [60, -45, 2.4], [52, 0, 4.2], [-10, -52, 2.2], [-15, -86, -1.3], [-60, -40, 1.4], [-80, 0, 1.4], [-100, -30, 0], [-114, -52, -0.8], [-130, -22, -1.6], [-80, -86, -1.7], [-110, -80, -2.1], [-155, -34, -4.2], [-60, 20, 2.6], [85, 35, -1.2], [50, 34, 2.4], [-142, -72, -2.8]];
const ground = (x, z) => { let s = 0, w = 0; for (const [a, b, h] of KNOWN) { const d = (x - a) ** 2 + (z - b) ** 2 + 4, k = 1 / (d * Math.sqrt(d)); s += h * k; w += k; } return s / w; };
const rise = (x) => lerp(-18.5, -4.2, clamp((x + 179) / 34)); // the way up from the Beulé gate
const clean = (r) => r.filter((p, i) => { const q = r[(i + r.length - 1) % r.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.35; });
const back = (r) => r.slice().reverse();
// the walls, from the north-west corner over north, east, south to the entrance in the west
const NIKE = back(Q.cliffNike), PLAT = clean([...back(Q.cl354), ...back(Q.cl355), ...back(Q.cliffN), ...back(Q.cliffE), ...back(Q.cliffS), ...NIKE, [-143.1, -40.64], [-142.9, -63.7], [-148.74, -63.85], [-148.56, -78.18], [-148.55, -79.5]]);
const WAY = [[-185.3, -41.5], [-161.81, -40.74], [-143.1, -40.64], [-142.9, -63.7], [-148.74, -63.85], [-148.56, -78.18], [-163.74, -79.17], [-164.13, -67.04], [-179.7, -65], [-184.7, -64.72]];
const ROCK = clean([...PLAT.slice(0, PLAT.length - 5), [-185.3, -41.5], [-184.7, -64.72], [-179.7, -65], [-164.13, -67.04], [-163.74, -79.17], [-148.56, -78.18], [-148.55, -79.5]]);
const FOOT = [Q.footN, Q.footE, Q.footS, Q.f225];
const HONEY = [0.66, 0.53, 0.345], NEW = [0.76, 0.70, 0.585], POROS = 0xb3a283, FL = 0.95;
const marble = (m, k = 0, f = FL) => m.set(M.MARBLE, mix(HONEY, NEW, k), f, 0.3);

export function build(lod) {
  const m = new Mesh(), hi = lod === 'near';
  const slab = (ring, y0, y1, under = false) => { m.extrude(ring, y0, y1); if (under) m.flat(ring, y0, { down: true }); };
  // a shaft with its flutes (flat facets catch the light), then the capital
  const shaft = (x, z, y0, H, r0, r1, { n = 20, seg = hi ? 40 : 7, part = 1, deep = 0.05, turn = 0 } = {}) => {
    const rows = hi ? 3 : 1, R = (t) => (r0 + (r1 - r0) * Math.pow(t, 1.25)), at = (i, t, y) => { const a = turn + (i / seg) * 2 * PI, r = R(t) * (hi ? (i % 2 ? 1 - deep : 1) : 0.98); return [x + Math.sin(a) * r, y, z + Math.cos(a) * r]; };
    void n; for (let j = 0; j < rows; j++) { const a = (j / rows) * part, b = ((j + 1) / rows) * part, ya = y0 + H * a, yb = y0 + H * b; for (let i = 0; i < seg; i++) m.quad(at(i, a, ya), at(i + 1, a, ya), at(i + 1, b, yb), at(i, b, yb)); }
    if (part < 1) m.flat(Array.from({ length: seg }, (_, i) => { const p = at(i, part, 0); return [p[0], p[2]]; }), y0 + H * part);
  };
  const doric = (x, z, y0, H, r0, r1, k = 0) => { marble(m, k); shaft(x, z, y0, H - 0.075 * H, r0, r1); const y = y0 + H * 0.925, a = r1 * 1.36; m.lathe([[r1, y], [r1 * 1.13, y + H * 0.014], [a * 0.98, y + H * 0.036]], hi ? 20 : 6, { cx: x, cz: z }); m.box(x - a, y + H * 0.036, z - a, x + a, y0 + H, z + a, { bottom: true }); };
  const ionic = (x, z, y0, H, r0, r1, along = 'x', k = 0.15) => {
    marble(m, k); if (hi) m.lathe([[r0 * 1.42, y0], [r0 * 1.5, y0 + r0 * 0.25], [r0 * 1.2, y0 + r0 * 0.5], [r0 * 1.32, y0 + r0 * 0.75], [r0 * 1.05, y0 + r0 * 0.95]], 16, { cx: x, cz: z });
    shaft(x, z, y0 + r0 * 0.9, H - r0 * 2.1, r0, r1, { seg: hi ? 24 : 6 }); const y = y0 + H, w = r1 * 1.55, d = r1 * 1.12, b = (p, q, a, c) => (along === 'x' ? m.box(x + p, a, z - d, x + q, c, z + d, { bottom: true }) : m.box(x - d, a, z + p, x + d, c, z + q, { bottom: true }));
    b(-w, w, y - r0 * 0.75, y - r0 * 0.2); if (hi) { b(-w * 1.12, -w * 0.5, y - r0 * 1.3, y - r0 * 0.3); b(w * 0.5, w * 1.12, y - r0 * 1.3, y - r0 * 0.3); } b(-w * 0.92, w * 0.92, y - r0 * 0.2, y);
  };

  // ================================================================= the plateau
  const cell = hi ? 3.5 : 16, bare = [0.47, 0.41, 0.325], dry = [0.31, 0.285, 0.165], path = [0.55, 0.49, 0.40];
  const clip = (ring, x0, z0, x1, z1) => { let r = ring; for (const [ax, lim, s] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) { const o = []; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], da = (a[ax] - lim) * s, db = (b[ax] - lim) * s; if (da >= 0) o.push(a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); o.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]); } } r = o.filter((p, i) => { const q = o[(i + o.length - 1) % o.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3; }); if (r.length < 3) return null; } return r; };
  const near = (x, z, line) => { let d = 1e9; for (let i = 0; i + 1 < line.length; i++) { const a = line[i], b = line[i + 1], l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = clamp(((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / l); d = Math.min(d, Math.hypot(x - lerp(a[0], b[0], t), z - lerp(a[1], b[1], t))); } return d; };
  const WALKS = [[[-116, -52], [-85, -49], [-55, -32], [0, -28], [40, -26], [62, -14], [60, 14]], [[-55, -32], [-50, -58], [-27, -66]], [[-27, -52], [6, -48], [12, -60], [8, -78]], [[62, -14], [95, -30], [118, -14]], [[-116, -50], [-108, -8], [-62, 26], [-10, 41], [38, 40]]];
  // ground in squares cut at the walls; colour and slope run smoothly over them
  const facet = (P, C, nrm = null) => { const i = P.map((p, k) => m.v(p, nrm ? nrm[k] : [0, 1, 0], p[0], p[2], C[k])); for (let k = 2; k < P.length; k++) m.I.push(i[0], i[k - 1], i[k]); };
  const field = (ring, h, tone) => {
    const X = ring.map((p) => p[0]), Z = ring.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), slope = (x, z) => { const a = h(x - 2, z) - h(x + 2, z), b = h(x, z - 2) - h(x, z + 2), l = Math.hypot(a, 4, b); return [a / l, 4 / l, b / l]; }; m.set(M.GRASS, null, 0.28);
    for (let a = Math.floor(x0 / cell); a * cell < x1; a++) for (let b = Math.floor(z0 / cell); b * cell < z1; b++) {
      let r = clip(ring, a * cell, b * cell, (a + 1) * cell, (b + 1) * cell); if (!r) continue; let ar = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; ar += p[0] * q[1] - q[0] * p[1]; } if (ar > 0) r = r.slice().reverse();
      const V = (p) => [p[0], h(p[0], p[1]), p[1]]; if (r.length === 4 && Math.abs(ar) > cell * cell * 1.98) facet(r.map(V), r.map((p) => tone(p[0], p[1])), r.map((p) => slope(p[0], p[1]))); else { const k = m.P.length / 3; m.flat(r, h); for (let i = k; i < m.P.length / 3; i++) { const c = tone(m.P[i * 3], m.P[i * 3 + 2]); m.C[i * 3] = c[0]; m.C[i * 3 + 1] = c[1]; m.C[i * 3 + 2] = c[2]; } }
    }
  };
  field(PLAT, ground, (x, z) => { const n = noise(x / 17 + 3, z / 17), n2 = noise(x / 5, z / 5 + 9), w = Math.min(...WALKS.map((l) => near(x, z, l))); return mix(mix(bare, dry, smooth(0.42, 0.72, n) * 0.85), path, w < 3.2 ? 0.9 : 0).map((v) => v * (0.9 + 0.22 * n2)); });
  field(WAY, (x, z) => rise(x) - (z > -61.5 && x < -143 ? 0.9 : 0.1), (x, z) => mix(bare, dry, 0.4 * noise(x / 6, z / 6)));
  // ---- walls round it: tall smooth ashlar in the south, older mixed courses in the north
  const S = [], R = ccw(ROCK); // counter-clockwise from above: outside on the right hand
  for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / (hi ? 2.5 : 14))); for (let k = 0; k < n; k++) S.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]); }
  const N = S.length, out = S.map((p, i) => { const a = S[(i + N - 1) % N], b = S[(i + 1) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
  const west = (p) => p[0] < -148 && p[1] < -40; // the way up
  const hit = (p, d) => { let best = 1e9; for (const l of FOOT) for (let i = 0; i + 1 < l.length; i++) { const a = l[i], b = l[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], q = d[0] * ez - d[1] * ex; if (Math.abs(q) < 1e-6) continue; const t = ((a[0] - p[0]) * ez - (a[1] - p[1]) * ex) / q, s = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / q; if (t > 0.5 && s >= 0 && s <= 1) best = Math.min(best, t); } return best < 34 ? Math.max(3, best) : west(p) ? 24 : 9; };
  let far = S.map((p, i) => hit(p, out[i])); for (let k = 0; k < (hi ? 3 : 1); k++) far = far.map((d, i) => (far[(i + N - 1) % N] + 2 * d + far[(i + 1) % N]) / 4);
  const top = S.map((p) => (west(p) ? rise(p[0]) + 0.8 : ground(p[0], p[1]) + 1.05)), low = S.map((p, i) => land(p[0] + out[i][0] * far[i], p[1] + out[i][1] * far[i]) - 3.5);
  const foot = S.map((p, i) => { const south = out[i][1] > 0.55, h = west(p) ? 5 : south ? 14 + 3 * noise(p[0] / 30, 5) : 6.5 + 4 * noise(p[0] / 14, p[1] / 14); return Math.max(low[i] + 2, top[i] - h); });
  for (let i = 0; i < N; i++) {
    const k = (i + 1) % N, a = S[i], b = S[k], south = out[i][1] > 0.55, kind = south ? [M.STONE, 0xb09d7d, 0.62, 0.36] : [M.RUBBLE, 0xa39276, 0.55];
    m.set(...kind); const lean = south ? 0.5 : 0.25, pa = [a[0] + out[i][0] * lean, a[1] + out[i][1] * lean], pb = [b[0] + out[k][0] * lean, b[1] + out[k][1] * lean];
    m.quad([pa[0], foot[i], pa[1]], [pb[0], foot[k], pb[1]], [b[0], top[k], b[1]], [a[0], top[i], a[1]]);
    if (hi) { const t = 0.8, ia = [a[0] - out[i][0] * t, a[1] - out[i][1] * t], ib = [b[0] - out[k][0] * t, b[1] - out[k][1] * t]; m.quad([a[0], top[i], a[1]], [b[0], top[k], b[1]], [ib[0], top[k], ib[1]], [ia[0], top[i], ia[1]]); m.quad([ib[0], top[k] - 2, ib[1]], [ia[0], top[i] - 2, ia[1]], [ia[0], top[i], ia[1]], [ib[0], top[k], ib[1]]); }
  }
  // ---- the rock below: steep, broken by clefts, with scrub where it flattens
  const rows = hi ? 11 : 2, rough = (i, j) => { const a = i * (hi ? 1 : 3.9); return (noise(a * 0.13, j * 0.22 + 3) - 0.5) * 3.4 + (noise(a * 0.42 + 9, j * 0.5) - 0.5) * 2.4 + (Math.abs(noise(a * 0.27 + 50, j * 0.12) - 0.5) - 0.2) * 3.2 + (noise(a * 1.1, j * 1.3 + 70) - 0.5) * 1.1; };
  const G = S.map((p, i) => Array.from({ length: rows + 1 }, (_, j) => {
    const t = j / rows, d = out[i], w = Math.sin(PI * Math.pow(t, 0.6)), q = rough(i, j), e = 0.3 + far[i] * Math.pow(t, 2.1) + (j < rows ? w * q * Math.min(1, far[i] / 7) : 0), y = lerp(foot[i] + 0.7, low[i], clamp(t + (j && j < rows ? (noise(i * 0.5 + 40, j * 1.7) - 0.5) * 0.09 : 0)));
    const green = smooth(0.42, 0.8, t) * smooth(0.4, 0.68, noise(i * 0.21, j * 0.6 + 20)), hollow = clamp(0.86 + q * 0.12, 0.5, 1.2), warm = noise(i * 0.09 + 5, j * 0.3); return { p: [p[0] + d[0] * e, y, p[1] + d[1] * e], c: mix(mix([0.44, 0.375, 0.29], [0.36, 0.335, 0.3], warm), [0.15, 0.165, 0.08], green * 0.85).map((v) => v * hollow) };
  }));
  const face = (a, b, c) => { const u = b.p.map((v, k) => v - a.p[k]), w = c.p.map((v, k) => v - a.p[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1, q = n.map((v) => v / l); facet([a.p, b.p, c.p], [a.c, b.c, c.c], [q, q, q]); };
  for (let i = 0; i < N; i++) for (let j = 0; j < rows; j++) { const k = (i + 1) % N; m.set(M.GRASS, null, 0.5 * (1 - (j + 0.5) / rows)); if ((i + j) % 2) { face(G[i][j + 1], G[k][j + 1], G[k][j]); face(G[i][j + 1], G[k][j], G[i][j]); } else { face(G[i][j + 1], G[k][j + 1], G[i][j]); face(G[k][j + 1], G[k][j], G[i][j]); } }
  if (hi) for (let i = 0; i < N; i += 3) for (const t of [0.62, 0.85]) if (rnd(i, t) > 0.45) { const p = S[i], e = far[i] * Math.pow(t, 2.1), h = 1.6 + 2.2 * rnd(i, t + 1); m.at(p[0] + out[i][0] * e, lerp(foot[i], low[i], t) - 0.3, p[1] + out[i][1] * e); tree(m, 0, 0, h, h * 0.55, i + 1, true); m.home(); }
  // buttresses of the south wall
  m.set(M.STONE, 0xb7a585, 0.62, 0.36); for (const r of Q.butt) { const c = r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]); m.extrude(r, land(c[0], c[1]) - 1, ground(c[0], c[1] - 4) - 1.6); }
  // the inner walls at the entrance: bastion of Nike, base of the north wing
  m.set(M.STONE, 0xc0ae8d, 0.75, 0.3); for (const [a, b] of [[[-143.1, -40.64], [-161.81, -40.74]], [[-148.74, -63.85], [-142.9, -63.7]], [[-148.56, -78.18], [-148.74, -63.85]]]) { const n = hi ? 6 : 2; for (let k = 0; k < n; k++) { const p = [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)], q = [lerp(a[0], b[0], (k + 1) / n), lerp(a[1], b[1], (k + 1) / n)]; m.quad([p[0], rise(p[0]) - 1, p[1]], [q[0], rise(q[0]) - 1, q[1]], [q[0], ground(...q) + 0.1, q[1]], [p[0], ground(...p) + 0.1, p[1]]); } }

  // ================================================================= Parthenon
  const B = 5.7; marble(m, 0.1, 0.8); for (const [y0, y1, r] of PA.steps) { if (y1 < 1.7 && !hi && y0 > 0) continue; slab(r, (y0 ? y0 : -1.4) + B, y1 + B); }
  const capOf = (c) => { let e = null, a = null; for (const q of PA.caps) if (Math.hypot(q[0] - c[0], q[1] - c[1]) < 0.7) { if (q[2] > 0) e = q; else a = q; } return [e, a]; };
  PA.cols.forEach((c, i) => {
    const [x, z, , y0, y1] = c, inner = y0 > 2, H = inner ? 9.3 : 9.6, r0 = inner ? 0.86 : 0.95, r1 = inner ? 0.67 : 0.735, [e, a] = capOf(c), k = z < -10 && x > -28 && x < 12 ? 0.35 + 0.5 * rnd(i, 3) : z > 10 && x > -16 && x < 8 ? 0.6 : 0.3 * rnd(i, 7);
    marble(m, k); shaft(x, z, y0 + B, H, r0, r1, { part: clamp((y1 - y0) / H) });
    if (e) m.lathe([[r1, e[3] + B], [r1 * 1.1, e[3] + 0.1 + B], [Math.max(e[2], r1 * 1.32), e[4] + B]], hi ? 20 : 6, { cx: x, cz: z });
    if (a) { const w = a[2] < 0 ? -a[2] : 1; m.box(x - w, a[3] + B, z - w, x + w, a[4] + B, z + w, { bottom: true }); }
  });
  marble(m, 0.12); for (const [y0, y1, r] of PA.beams) { if (y1 - y0 < 0.06) continue; slab(r, y0 + B, y1 + B, true); }
  if (hi) { // triglyphs with their slots
    for (const [x, z] of PA.tri) { const side = Math.abs(z - 15.06) < 1.6 ? [0, 1] : Math.abs(z + 14.11) < 1.6 ? [0, -1] : x > 0 ? [1, 0] : [-1, 0], w = 0.42, d = 0.55, bx = (u0, u1, v0, v1, ya, yb) => { const p = side[0] ? [x + side[0] * v0, z + u0, x + side[0] * v1, z + u1] : [x + u0, z + side[1] * v0, x + u1, z + side[1] * v1]; m.box(Math.min(p[0], p[2]), ya + B, Math.min(p[1], p[3]), Math.max(p[0], p[2]), yb + B, Math.max(p[1], p[3]), { bottom: true }); };
      marble(m, 0.05); for (const u of [-0.29, 0, 0.29]) bx(u - 0.1, u + 0.1, -0.2, d * 0.5 + 0.06, 13.62, 14.8); bx(-w, w, -0.2, d * 0.5 + 0.09, 14.78, 14.95); bx(-w, w, -0.2, d * 0.5 + 0.1, 13.42, 13.6); }
  }
  for (const [y0, y1, r] of PA.walls) { m.set(M.MARBLE, mix(HONEY, NEW, y0 < 4 ? 0.12 : 0.3), FL, 0.3); slab(r, (y0 < 2.6 ? 2.3 : y0) + B, y1 + B, y0 > 5); }
  // gable ends: complete in the west, only the corners in the east
  marble(m, 0.08); const gable = (x0, x1, z0, h0, z1, h1) => { const p = (x, z, h) => [x, h + B, z], e = 15.34; m.quad(p(x1, z1, e), p(x1, z0, e), p(x1, z0, h0), p(x1, z1, h1)); m.quad(p(x0, z0, e), p(x0, z1, e), p(x0, z1, h1), p(x0, z0, h0)); m.quad(p(x0, z1, h1), p(x1, z1, h1), p(x1, z0, h0), p(x0, z0, h0)); if (h0 > e + 0.6) m.quad(p(x0, z0, e), p(x0, z0, h0), p(x1, z0, h0), p(x1, z0, e)); if (h1 > e + 0.6) m.quad(p(x0, z1, e), p(x1, z1, e), p(x1, z1, h1), p(x0, z1, h1)); };
  const rake = (x0, x1, z0, h0, z1, h1) => { gable(x0 + 0.45, x1 - 0.45, z0, h0 - 0.4, z1, h1 - 0.4); const p = (x, z, h) => [x, h + B, z], a = 0.42; for (const [s, c] of [[0, 1], [-a, -1]]) { const q = [p(x0 - 0.35, z0, h0 + s), p(x1 + 0.35, z0, h0 + s), p(x1 + 0.35, z1, h1 + s), p(x0 - 0.35, z1, h1 + s)]; m.quad(...(c > 0 ? q.reverse() : q)); } for (const x of [x0 - 0.35, x1 + 0.35]) m.quad(p(x, z0, h0 - a), p(x, z1, h1 - a), p(x, z1, h1), p(x, z0, h0)); };
  rake(-46.0, -44.3, -15.6, 15.72, 0.46, 19.96); rake(-46.0, -44.3, 0.46, 19.96, 16.5, 15.72); rake(22.0, 23.7, 8.48, 18, 16.5, 15.83); rake(22.0, 23.7, -15.6, 15.83, -9.55, 17.5);
  // blocks lying round it, and the masons' huts in the south
  if (hi) for (let i = 0; i < 150; i++) { const a = rnd(i, 1), s = i % 3, x = s === 0 ? lerp(-110, 40, a) : s === 1 ? lerp(-60, 45, a) : lerp(-45, 50, a), z = s === 0 ? lerp(-44, -24, rnd(i, 2)) : s === 1 ? lerp(22, 29, rnd(i, 2)) : lerp(-52, -30, rnd(i, 4)); if (Math.min(...WALKS.map((l) => near(x, z, l))) < 3) continue; const w = 0.35 + 0.75 * rnd(i, 5), d = 0.3 + 0.4 * rnd(i, 6), h = 0.3 + 0.5 * rnd(i, 8); marble(m, 0.5 * rnd(i, 9), 0.5); m.at(x, ground(x, z) - 0.1, z, rnd(i, 10) * PI); m.box(-w, 0, -d, w, h, d); m.home(); }
  m.set(M.PLASTER, 0xcbc3b2, 0.3); for (const r of [Q.office, ...(hi ? Q.huts : [])]) { const c = r[0], g = ground(c[0], c[1]); m.set(M.PLASTER, 0xc9c0ad, 0.25); m.walls(r, g - 1.5, g + 2.9); m.set(M.METAL, 0xb9b4a8, 0.2); m.flat(r, g + 2.95); }

  // ================================================================= Erechtheion (turned by 8.8° against the Parthenon)
  m.at(2.36, 0, -57.64, -0.1537); const e0 = 2.0, es = e0 + 0.8; marble(m, 0.12, 0.85); for (let k = 0; k < 3; k++) m.box(-23.4 + k * 0.3, -3, -12.95 + k * 0.3, -k * 0.3, e0 + 0.27 * (k + 1), -k * 0.3);
  const eh = es + 6.6, thick = 0.65, W0 = [-22.3, -12.1, -2.9, -0.95]; // x0 z0 x1 z1 of the cella
  marble(m, 0.18); m.box(W0[0], es, W0[3] - thick, W0[2], eh, W0[3], { bottom: false }); m.box(W0[0], -2, W0[1], W0[2], eh, W0[1] + thick);
  { const wins = hi ? [-2.4, 0, 2.4].map((u) => ({ u: 5.6 + u, y: es + 2.9, w: 1.15, h: 2.3, d: 0.6, pane: [M.PLAIN, 0x2a2521, 0.2] })) : []; wall(m, [W0[0], W0[1]], [W0[0], W0[3]], -2, eh, wins, { hi }); m.box(W0[0] + 0.05, -2, W0[1] + thick, W0[0] + thick, es + 2.2, W0[3] - thick); if (hi) for (const u of [-3.6, -1.2, 1.2, 3.6]) ionic(W0[0] - 0.02, (W0[1] + W0[3]) / 2 + u, es + 1.9, 4.7, 0.3, 0.26, 'z', 0.2); }
  marble(m, 0.18); m.box(W0[2] - thick, es, W0[1] + thick, W0[2], es + 2.4, -8.1); m.box(W0[2] - thick, es, -4.9, W0[2], es + 2.4, W0[3] - thick);
  for (let i = 0; i < 6; i++) ionic(-1.15, -11.75 + i * 2.1, es, 6.59, 0.35, 0.3, 'z');
  const crown = (x0, z0, x1, z1, y, dark = true) => { marble(m, 0.15); m.box(x0, y, z0, x1, y + 0.7, z1, { bottom: true }); m.set(M.STONE, dark ? 0x77746c : 0xcdbf9f, 0.7, 0.5); m.box(x0 + 0.04, y + 0.7, z0 + 0.04, x1 - 0.04, y + 1.35, z1 - 0.04); marble(m, 0.2); m.box(x0 - 0.28, y + 1.35, z0 - 0.28, x1 + 0.28, y + 1.6, z1 + 0.28, { bottom: true }); };
  crown(-1.55, -12.15, -0.75, -0.85, es + 6.59); crown(W0[0], W0[1], W0[2] + 1.4, W0[1] + thick, eh); crown(W0[0], W0[3] - thick, W0[2] + 1.4, W0[3], eh); crown(W0[0], W0[1] + thick, W0[0] + thick, W0[3] - thick, eh);
  m.set(M.GRASS, [0.42, 0.37, 0.29], 0.3); m.flat([[W0[0], W0[1]], [W0[2], W0[1]], [W0[2], W0[3]], [W0[0], W0[3]]], e0 + 0.2);
  // north porch, three metres lower
  marble(m, 0.12, 0.85); for (let k = 0; k < 3; k++) m.box(-27.2 + k * 0.3, -5, -20 + k * 0.3, -14.9 - k * 0.3, -1.4 + 0.27 * (k + 1), -12.9); const ns = -0.6; for (const [x, z] of [[-25.75, -18.9], [-22.6, -18.9], [-19.45, -18.9], [-16.3, -18.9], [-25.75, -15.7], [-16.3, -15.7]]) ionic(x, z, ns, 7.63, 0.41, 0.35);
  marble(m, 0.15); const nt = ns + 7.63; m.box(-26.3, nt, -19.4, -15.75, nt + 0.75, -12.1, { bottom: true }); m.set(M.STONE, 0x7d7a72, 0.7, 0.5); m.box(-26.25, nt + 0.75, -19.35, -15.8, nt + 1.4, -12.1); marble(m, 0.3); m.box(-26.6, nt + 1.4, -19.7, -15.45, nt + 1.65, -11.9, { bottom: true });
  m.quad([-26.6, nt + 1.65, -11.9], [-21.05, nt + 2.6, -11.9], [-21.05, nt + 2.6, -19.7], [-26.6, nt + 1.65, -19.7]); m.quad([-21.05, nt + 2.6, -11.9], [-15.45, nt + 1.65, -11.9], [-15.45, nt + 1.65, -19.7], [-21.05, nt + 2.6, -19.7]); m.tri([-15.45, nt + 1.65, -19.7], [-26.6, nt + 1.65, -19.7], [-21.05, nt + 2.6, -19.7]);
  // porch of the maidens
  marble(m, 0.2); m.box(-23.3, -1, -0.95, -17.4, e0 + 0.7, 3.4); m.box(-23.05, e0 + 0.7, -0.95, -17.65, e0 + 2.55, 3.1); const kp = e0 + 2.55;
  for (const [x, z] of [[-22.6, 2.65], [-21.1, 2.65], [-19.6, 2.65], [-18.1, 2.65], [-22.6, 1.05], [-18.1, 1.05]]) {
    marble(m, 0.25); if (!hi) { m.box(x - 0.22, kp, z - 0.22, x + 0.22, kp + 2.35, z + 0.22); continue; }
    const P = [[0.31, 0], [0.32, 0.35], [0.30, 0.85], [0.27, 1.12], [0.23, 1.3], [0.27, 1.48], [0.265, 1.66], [0.17, 1.76], [0.1, 1.82], [0.12, 1.9], [0.135, 2.0], [0.12, 2.1], [0.19, 2.16], [0.26, 2.28]], sg = 28, pt = (i, j) => { const a = (i / sg) * 2 * PI, r = P[j][0] * (P[j][1] < 1.2 && i % 2 ? 0.86 : 1); return [x + Math.sin(a) * r, kp + P[j][1], z + Math.cos(a) * r * 0.88]; };
    for (let j = 0; j + 1 < P.length; j++) for (let i = 0; i < sg; i++) m.quad(pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)); m.box(x - 0.34, kp + 2.28, z - 0.34, x + 0.34, kp + 2.36, z + 0.34);
  }
  marble(m, 0.2); m.box(-23.2, kp + 2.36, -0.95, -17.5, kp + 2.95, 3.25, { bottom: true }); m.box(-23.4, kp + 2.95, -0.95, -17.3, kp + 3.3, 3.45, { bottom: true });
  m.home(); { const [x, z] = [-24.5, -55.5]; m.at(x, ground(x, z), z); tree(m, 0, 0, 5, 2.4, 5, hi); m.home(); } // the olive tree

  // ================================================================= Propylaea
  const pw = -2.8, pe = -1.35, X0 = -142, X1 = -117.3, ZN = -62.2, ZS = -41.2, ZC = -51.7, off = [-9.9, -6.35, -2.8, 2.8, 6.35, 9.9];
  marble(m, 0.12, 0.85); for (let k = 0; k < 4; k++) m.box(X0 - 1.35 + k * 0.4, -7, ZN - 0.5, -126, pw - 0.3 * (3 - k), ZS + 0.5); m.box(-126.2, -5, ZN - 0.4, X1 + 0.4, pe, ZS + 0.4);
  if (hi) for (let k = 0; k < 4; k++) m.box(-128.6 + k * 0.42, pw, ZN + 1.2, -126, pw + 0.29 * (k + 1), ZS - 1.2);
  marble(m, 0.18); const ph = pw + 8.81; m.box(-138.9, pw - 2, ZN, X1 - 1.6, ph + 1.1, ZN + 1.25); m.box(-138.9, pw - 2, ZS - 1.25, X1 - 1.6, ph + 1.1, ZS);
  for (const o of off) { doric(-140.85, ZC + o, pw, 8.81, 0.78, 0.6, 0.15 * rnd(o)); doric(-118.55, ZC + o, pe, 8.53, 0.78, 0.6, 0.2 * rnd(o, 4)); }
  for (const x of [-137, -133.3, -129.6]) for (const z of [-54.33, -49]) ionic(x, z, pw, 10.2, 0.52, 0.44, 'z', 0.25);
  // wall with the five doors
  { const doors = [[-9, 1.5, 3.4], [-5.6, 2.9, 5.4], [0, 4.2, 7.4], [5.6, 2.9, 5.4], [9, 1.5, 3.4]].map(([o, w, h]) => ({ u: 10.5 + o, y: pe + 0.01, w, h, d: 1.25, pane: null })); marble(m, 0.18); wall(m, [-126.3, ZC - 10.5], [-126.3, ZC + 10.5], pe, pe + 9.2, doors, { hi: true }); wall(m, [-125.05, ZC + 10.5], [-125.05, ZC - 10.5], pe, pe + 9.2, doors.map((d) => ({ ...d, d: 0.02 })), { hi: true }); m.flat([[-126.3, ZC - 10.5], [-125.05, ZC - 10.5], [-125.05, ZC + 10.5], [-126.3, ZC + 10.5]], pe + 9.2); }
  const beam = (x0, z0, x1, z1, y, part = 1) => { marble(m, 0.2); m.box(x0, y, z0, x1, y + 1.12, z1, { bottom: true }); const zl = lerp(z0, z1, part); marble(m, 0.12); m.box(x0 + 0.05, y + 1.12, z0 + 0.05, x1 - 0.05, y + 2.3, zl - 0.05); m.box(x0 - 0.4, y + 2.3, z0 - 0.4, x1 + 0.4, y + 2.65, zl, { bottom: true });
    if (hi) for (let z = z0 + 0.6; z < zl - 0.4; z += 1.82) for (const x of [x0, x1]) for (const u of [-0.27, 0, 0.27]) m.box(x - 0.1, y + 1.16, z + u - 0.09, x + 0.1, y + 2.2, z + u + 0.09); };
  beam(-141.7, ZN - 0.35, -140, ZS + 0.35, ph, 0.72); beam(-119.4, ZN - 0.35, -117.7, ZS + 0.35, pe + 8.53);
  marble(m, 0.75); m.box(-139.6, ph + 1.35, ZN + 0.2, -126.6, ph + 2.0, -54.0, { bottom: true }); m.box(-139.6, ph + 1.35, -49.3, -132.4, ph + 2.0, ZS - 0.2, { bottom: true }); // new marble ceiling over parts of the hall
  // north wing (picture hall) with its porch, south wing
  marble(m, 0.15); const nw = (x0, z0, x1, z1, h) => { m.box(x0, pw - 1.5, z0, x1, pw + h, z1); }; nw(-148.7, -79.5, -136.4, -78.5, 7.4); nw(-148.7, -79.5, -147.7, -68.8, 7.4); nw(-137.4, -79.5, -136.4, -61.5, 7.4); nw(-148.7, -64.8, -147.7, -63.9, 7.4);
  wall(m, [-148.7, -68.8], [-137, -68.8], pw - 1, pw + 7.4, [{ u: 5.5, y: pw, w: 2.0, h: 4.2, d: 0.9, pane: [M.PLAIN, 0x1d1a17, 0.2] }, ...[2.4, 8.6].map((u) => ({ u, y: pw + 1.9, w: 0.9, h: 2.1, d: 0.6, pane: [M.PLAIN, 0x1d1a17, 0.2] }))], { hi }); m.set(M.PLASTER, 0xb8ab92, 0.4); m.flat([[-148.4, -79.2], [-136.7, -79.2], [-136.7, -68.7], [-148.4, -68.7]], pw + 7.0);
  marble(m, 0.12, 0.85); m.box(-148.7, pw - 3, -79.5, -136.4, pw, -63.6); for (const x of [-145.9, -142.55, -139.2]) doric(x, -64.6, pw, 5.85, 0.53, 0.42, 0.1); marble(m, 0.18); m.box(-148.7, pw + 5.85, -65.3, -136.4, pw + 7.7, -63.95, { bottom: true }); m.box(-149, pw + 7.7, -65.6, -136.2, pw + 7.95, -63.6, { bottom: true });
  marble(m, 0.12, 0.85); m.box(-146.6, pw - 3, -39.8, -136.8, pw, -32.7); for (const x of [-145.3, -141.95, -138.6]) doric(x, -39.2, pw, 5.85, 0.53, 0.42, 0.1); marble(m, 0.18); m.box(-146.6, pw + 5.85, -39.85, -136.8, pw + 7.7, -38.55, { bottom: true }); nw(-146.6, -33.6, -136.8, -32.7, 7.4); nw(-137.7, -41.2, -136.8, -32.7, 7.4);
  m.set(M.STONE, POROS, 0.5, 0.35); m.walls(Q.pina, -6, 1.4); m.set(M.PLASTER, 0xb5a88f, 0.3); m.flat(Q.pina, 1.4); // halls behind the north wing

  // ================================================================= temple of Athena Nike, pedestal of Agrippa, Beulé gate, the steps
  m.at(-158.25, 0, -36.45, -0.311); const nk = -4.2; marble(m, 0.15, 0.9); for (let k = 0; k < 3; k++) m.box(-4.15 + k * 0.28, nk - 1, -2.75 + k * 0.28, 4.15 - k * 0.28, nk + 0.28 * (k + 1), 2.75 - k * 0.28); const nz = nk + 0.84;
  for (const x of [-3.2, 3.2]) for (const z of [-1.95, -0.65, 0.65, 1.95]) ionic(x, z, nz, 4.04, 0.27, 0.225, 'z', 0.3); marble(m, 0.3); m.box(-2.0, nz, -2.15, 2.0, nz + 4.04, -1.75); m.box(-2.0, nz, 1.75, 2.0, nz + 4.04, 2.15); m.box(-2.0, nz, -1.8, -1.6, nz + 4.04, 1.8); for (const z of [-1.0, 1.0]) m.box(1.7, nz, z - 0.2, 2.0, nz + 4.04, z + 0.2);
  m.box(-3.5, nz + 4.04, -2.25, 3.5, nz + 4.65, 2.25, { bottom: true }); m.box(-3.45, nz + 4.65, -2.2, 3.45, nz + 5.1, 2.2); m.box(-3.75, nz + 5.1, -2.5, 3.75, nz + 5.3, 2.5, { bottom: true }); m.home();
  m.at(-155.95, 0, -64.35, 0.092); m.set(M.STONE, 0xa7a399, 0.75, 0.36); const ag = rise(-156); m.box(-3.1, ag - 2, -2.6, 3.1, ag + 4.4, 2.6); m.box(-2.75, ag + 4.4, -2.25, 2.75, ag + 4.9, 2.25); m.box(-2.35, ag + 4.9, -1.9, 2.35, ag + 12.2, 1.9); m.box(-2.75, ag + 12.2, -2.3, 2.75, ag + 13.0, 2.3, { bottom: true }); m.home();
  { const g = -18.5; m.set(M.STONE, 0xc3b18f, 0.8, 0.32); m.box(-185, g - 5, -65, -178.8, g + 9.4, -55.8); m.box(-185.2, g - 5, -48.7, -179.4, g + 9.4, -41.4); wall(m, [-181.2, -56], [-181.2, -48.5], g - 3, g + 8.6, [{ u: 3.75, y: g, w: 1.95, h: 3.6, d: 1.4, pane: [M.PLAIN, 0x1a1714, 0.2] }], { hi }); m.quad([-179.7, g - 3, -48.5], [-179.7, g - 3, -56], [-179.7, g + 8.6, -56], [-179.7, g + 8.6, -48.5]); m.flat([[-181.2, -56], [-179.7, -56], [-179.7, -48.5], [-181.2, -48.5]], g + 8.6); marble(m, 0.1); m.box(-181.35, g + 5.4, -56, -181.1, g + 6.6, -48.5, { bottom: true }); m.box(-181.6, g + 8.3, -56, -179.4, g + 8.75, -48.5, { bottom: true }); }
  marble(m, 0.05, 0.7); { const n = hi ? 46 : 6, xa = -177, xb = -143.6, za = -60.8, zb = -42.2; for (let i = 0; i < n; i++) { const x = lerp(xa, xb, i / n), x2 = lerp(xa, xb, (i + 1) / n), y = lerp(-18.3, -4.0, i / n), y2 = lerp(-18.3, -4.0, (i + 1) / n); m.quad([x, y, za], [x, y, zb], [x, y2, zb], [x, y2, za]); m.quad([x, y2, zb], [x2, y2, zb], [x2, y2, za], [x, y2, za]); } m.set(M.STONE, 0xb3a180, 0.6, 0.3); for (const z of [za - 0.5, zb]) m.quad([xa, -20, z], [xb, -6, z], [xb, -3.6, z], [xa, -17.9, z]); for (const z of [za, zb + 0.5]) m.quad([xb, -6, z], [xa, -20, z], [xa, -17.9, z], [xb, -3.6, z]); m.quad([xa, -17.9, za], [xb, -3.6, za], [xb, -3.6, za - 0.5], [xa, -17.9, za - 0.5]); m.quad([xa, -17.9, zb + 0.5], [xb, -3.6, zb + 0.5], [xb, -3.6, zb], [xa, -17.9, zb]); }

  // ================================================================= smaller things
  m.set(M.PLASTER, 0xc2b394, 0.4); m.walls(Q.museum, -4, 2.9); m.set(M.PLASTER, 0xa89c86, 0.3); m.flat(Q.museum, 2.6); // the old museum lies in a hollow
  m.set(M.STONE, 0xa89a7c, 0.45, 0.4); for (const r of Q.oldin) { const g = ground(r[0][0], r[0][1]); m.extrude(r, g - 1, g + 0.55); }
  { const g = ground(51, 0.6); marble(m, 0.1, 0.6); m.lathe([[4.25, g - 1], [4.25, g + 0.5], [4.25, g + 0.5], [3.7, g + 0.5], [3.7, g + 0.5], [3.7, g + 0.95], [3.7, g + 0.95], [0.01, g + 0.95]], hi ? 28 : 8, { cx: 51, cz: 0.6 }); }
  if (hi) { m.set(M.STONE, 0xa3967a, 0.4, 0.4); for (const r of [Q.old, Q.brau, Q.zeus, Q.arre]) for (let i = 0; i < r.length - (r === Q.brau ? 1 : 0); i++) { const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (L < 0.8 || Math.hypot(c[0] + 60, c[1] + 100) < 0) continue; m.at(c[0], ground(...c), c[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])); m.box(-L / 2, -0.8, -0.35, L / 2, 0.35, 0.35); m.home(); } }
  // the flag on the lookout in the north-east
  { const x = 121, z = -9.5, y = ground(x, z); m.set(M.STONE, 0xb09d7d, 0.6, 0.35); m.lathe([[5.4, y - 3], [5.2, y + 1.6], [5.2, y + 1.6], [4.6, y + 1.6], [4.6, y + 1.6], [4.6, y + 0.9]], hi ? 18 : 6, { cx: x, cz: z }); flagGR(m, x, y, z, 17, 4, 0.37, hi); }

  // ================================================================= the theatres at the foot of the rock
  // half round of seats: middle of the orchestra, direction of the stage wall, u along it, v towards the stage; tiers from the bottom up
  const place = (cx, cz, dir) => m.at(cx, 0, cz, -Math.atan2(dir[1], dir[0]));
  const seats = (r0, y0, tiers, foot, { tread, riser, stair, back, over = 1.1, stairs = [] }) => {
    const seg = hi ? 60 : 14, half = { a0: PI / 2, a1: 1.5 * PI }, ends = []; let r = r0, y = y0;
    tiers.forEach(([rows, deep, rise, path, step], t) => {
      const n = hi ? rows : 1, dr = rows * deep / n, dy = rows * rise / n;
      if (hi) for (let k = 0; k < n; k++) { const a = r + dr * k, b = y + dy * k; m.set(...riser); m.lathe([[a, b + dy], [a, b]], seg, half); m.set(...tread); m.lathe([[a + dr, b + dy], [a, b + dy]], seg, half); ends.push([a, a + dr, b + dy]); }
      else { m.set(...tread); m.lathe([[r + dr, y + dy], [r, y]], seg, half); ends.push([r, r + dr, y + dy]); }
      if (hi) { m.set(...stair); const N = stairs[t] || 7; for (let i = 0; i < N; i++) { const a = lerp(PI / 2 + 0.7 / r, 1.5 * PI - 0.7 / r, i / (N - 1)), s = Math.sin(a), c = Math.cos(a), w = 0.42, P = (q, g, h) => [s * q + c * g, h, c * q - s * g]; m.quad(P(r, w, y + dy + 0.04), P(r, -w, y + dy + 0.04), P(r + dr * n - dr, -w, y + dy * n + 0.04), P(r + dr * n - dr, w, y + dy * n + 0.04)); } }
      r += rows * deep; y += rows * rise;
      if (path) { m.set(...stair); m.lathe([[r + path, y], [r, y]], seg, half); m.set(...riser); m.lathe([[r + path, y + step], [r + path, y]], seg, half); ends.push([r, r + path, y]); r += path; y += step; }
    });
    m.set(...back); m.lathe([[r + 1.5, foot], [r + 1.2, y + over], [r + 1.2, y + over], [r, y + over], [r, y + over], [r, y]], seg, half); ends.push([r, r + 1.2, y + over]);
    for (const [a, b, h] of ends) for (const s of [1, -1]) { const x0 = s > 0 ? a : -b, x1 = s > 0 ? b : -a; m.quad([x0, foot, 0], [x1, foot, 0], [x1, h, 0], [x0, h, 0]); }
    return [r, y];
  };
  const WHITE = [M.MARBLE, [0.70, 0.655, 0.565], 0.9, 0.3], SHADE = [M.MARBLE, [0.50, 0.46, 0.385], 0.9, 0.3], STEP = [M.MARBLE, [0.56, 0.52, 0.44], 0.9, 0.3], WALLS = [M.STONE, 0xb7a181, 0.95, 0.36], DARK = [M.PLAIN, 0x1b1712, 0.2];
  { // Odeon of Herodes Atticus: 32 rows of new marble, stage front of three storeys with open arches
    const y0 = -41.2, foot = -50.5; place(-207.5, 44.1, [0.942, 0.336]);
    seats(10.2, y0, [[19, 0.82, 0.37, 1.3, 0.8], [13, 0.82, 0.37, 0, 0]], foot, { tread: WHITE, riser: SHADE, stair: STEP, back: WALLS, stairs: [6, 11] });
    m.set(M.MARBLE, [0.56, 0.565, 0.555], 0.9, 0.3); { const O = [[-19.2, 0], [-19.2, 13.4], [19.2, 13.4], [19.2, 0]]; for (let i = 0; i <= 24; i++) { const a = PI / 2 + PI * i / 24; O.push([Math.sin(a) * 10.3, Math.cos(a) * 10.3]); } m.flat(O, y0); }
    m.set(M.PLASTER, 0x6e665b, 0.7); m.box(-17.4, y0, 4.8, 17.4, y0 + 1.35, 12.7);
    // the stage front stands free above the second storey: the same openings on both sides, sky behind them
    const zs = 15.7, zn = 13.3, D = zs - zn, W = 38, H = [[W, -29.5], [W - 2.4, -29.5], [W - 2.4, -25.8], [W - 5.6, -25.8], [W - 5.6, -23.1], [W - 9.5, -23.4], [W - 9.5, -21.6], [W - 17, -21.3], [W - 24, -21.5], [W - 24, -22.6], [W - 30, -22.2], [W - 30, -24.7], [W - 34.5, -24.9], [W - 34.5, -28.4], [0, -28.4]];
    const open = []; for (let i = 0; i < 9; i++) { const u = 3 + i * 4; open.push([u, -38.6, 2.55, 5.4]); if (i > 1 && i < 8) open.push([u, -30.2, 2.2, 5.0]); }
    const doors = [9, 19, 29].map((u) => [u, u === 19 ? 3.0 : 2.4, u === 19 ? 5.4 : 4.6]), nic = [4.6, 13.6, 24.4, 33.4];
    m.set(...WALLS); wall(m, [-19, zs], [19, zs], foot, -28.4, [...open.map(([u, y, w, h]) => ({ u, y, w, h, arch: true, d: D, pane: null, seg: 8 })), ...doors.map(([u, w, h]) => ({ u, y: -48.4, w, h, arch: true, d: 1.3, pane: DARK, seg: 8 })), ...nic.map((u) => ({ u, y: -46.9, w: 1.5, h: 3.2, arch: true, d: 0.7, pane: [M.STONE, 0x8f7a5e, 0.9, 0.36], seg: 6 }))], { hi, top: () => H });
    m.set(...WALLS); wall(m, [19, zn], [-19, zn], y0 - 1, -28.4, [...open.map(([u, y, w, h]) => ({ u: W - u, y, w, h, arch: true, d: 0.01, pane: null, seg: 8 })), ...(hi ? [...doors.map(([u, w]) => ({ u: W - u, y: y0 + 1.35, w, h: 4.4, arch: true, d: 1.0, pane: DARK, seg: 8 })), ...nic.map((u) => ({ u: W - u, y: y0 + 1.9, w: 1.7, h: 3.4, arch: true, d: 0.7, pane: [M.STONE, 0x8f7a5e, 0.9, 0.36], seg: 6 }))] : [])], { hi, top: () => H.map(([u, y]) => [W - u, y]).reverse() });
    m.set(...WALLS); for (let i = 0; i + 1 < H.length; i++) { const p = H[i], q = H[i + 1]; m.quad([q[0] - 19, q[1], zs], [p[0] - 19, p[1], zs], [p[0] - 19, p[1], zn], [q[0] - 19, q[1], zn]); }
    m.quad([19, foot, zs], [19, foot, zn], [19, -29.5, zn], [19, -29.5, zs]); m.quad([-19, foot, zn], [-19, foot, zs], [-19, -28.4, zs], [-19, -28.4, zn]);
    if (hi) for (const [z, s] of [[zs, 1], [zn, -1]]) for (const y of [-39.6, -31.1]) m.box(-19, y, s > 0 ? z : z - 0.35, 19, y + 0.45, s > 0 ? z + 0.35 : z, { bottom: true }); // string courses
    // side wings: staircases and halls, open to the sky today
    const wing = (x0, x1, z0, z1, y1, n) => { const t = 1.25, c = [M.STONE, 0xb7a181, 0.95, 0.36], a = (L, k) => [...row(L, k, -48.2, 2.3, 4.7, { arch: true, d: 1.1, pane: DARK, seg: 7 }), ...row(L, k, -38.4, 2.1, 4.6, { arch: true, d: 1.1, pane: DARK, seg: 7 })];
      m.set(...c); block(m, [x0, z0, x1, z1], foot, y1, { s: (L) => a(L, n), e: (L) => (x1 > 0 ? a(L, 3) : []), w: (L) => (x0 < 0 ? a(L, 3) : []) }, { hi });
      m.set(...c); const i0 = x0 + t, i1 = x1 - t, j0 = z0 + t, j1 = z1 - t, f = y1 - (hi ? 5.5 : 1.5), R = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], I = [[i0, j0], [i1, j0], [i1, j1], [i0, j1]]; m.flat(R, y1, { holes: [I] }); m.set(M.STONE, 0x9d8768, 0.6, 0.36); m.flat(I, f);
      m.quad([i0, f, j0], [i1, f, j0], [i1, y1, j0], [i0, y1, j0]); m.quad([i1, f, j1], [i0, f, j1], [i0, y1, j1], [i1, y1, j1]); m.quad([i0, f, j1], [i0, f, j0], [i0, y1, j0], [i0, y1, j1]); m.quad([i1, f, j0], [i1, f, j1], [i1, y1, j1], [i1, y1, j0]); };
    wing(19, 30.5, 0.4, 18.6, -29.5, 3); wing(30.5, 41.5, 0.4, 17.4, -32.4, 3); wing(-30.5, -19, 0.4, 18.6, -28.4, 3); wing(-41.5, -30.5, 0.4, 17.4, -31.2, 3);
    m.set(M.STONE, 0xa79a83, 0.5, 0.36); m.box(-24, -54, 18.6, 30, -47.4, 27.5); m.box(-20, -54, 27.5, 26, -47.9, 28.3); m.box(-20, -54, 28.3, 26, -48.4, 29.1); m.home();
  }
  { // Stoa of Eumenes: the arcade that holds the slope back
    const a = [-157.5, 60.4], b = [-12.9, 112], n = hi ? 10 : 5, dx = (b[0] - a[0]) / n, dz = (b[1] - a[1]) / n, L = Math.hypot(dx, dz), o = [-dz / L, dx / L], set = [M.STONE, 0xb09b7b, 0.6, 0.36];
    for (let k = 0; k < n; k++) { const p = [a[0] + dx * k, a[1] + dz * k], q = [p[0] + dx, p[1] + dz], g = Math.min(land(p[0] + o[0] * 3, p[1] + o[1] * 3), land(q[0] + o[0] * 3, q[1] + o[1] * 3)), y0 = g - 2, y1 = g + 7.2 - (rnd(k, 5) > 0.7 ? 1.4 : 0), B = [p[0] - o[0] * 1.7, p[1] - o[1] * 1.7], C = [q[0] - o[0] * 1.7, q[1] - o[1] * 1.7];
      m.set(...set); wall(m, p, q, y0, y1, row(L, 4, g - 0.6, 2.85, 6.0, { arch: true, d: 0.85, pane: [M.STONE, 0x8a785d, 0.6, 0.36], seg: 7 }), { hi }); m.set(...set); m.flat([p, q, C, B], y1); m.quad([C[0], y0, C[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [C[0], y1, C[1]]); m.quad([q[0], y0, q[1]], [C[0], y0, C[1]], [C[0], y1, C[1]], [q[0], y1, q[1]]); m.quad([B[0], y0, B[1]], [p[0], y0, p[1]], [p[0], y1, p[1]], [B[0], y1, B[1]]); }
  }
  { // Theatre of Dionysus: the lower rows and the thrones stand, further up single stones lie in the slope
    const y0 = -49.0, old = [M.MARBLE, [0.52, 0.47, 0.385], 0.7, 0.3]; place(59.3, 152, [0.994, -0.108]);
    const [r1, y1] = seats(10.6, y0, [[2, 0.95, 0.42, 1.0, 0.1], [20, 0.84, 0.335, 0, 0]], -55, { tread: old, riser: [M.MARBLE, [0.39, 0.35, 0.285], 0.7, 0.3], stair: [M.MARBLE, [0.45, 0.41, 0.34], 0.7, 0.3], back: [M.RUBBLE, 0x94866e, 0.6], over: 0.1, stairs: [14, 14] });
    m.set(M.MARBLE, [0.47, 0.455, 0.42], 0.7, 0.3); { const O = [[-10.7, 0], [-10.7, 6], [10.7, 6], [10.7, 0]]; for (let i = 0; i <= 20; i++) { const a = PI / 2 + PI * i / 20; O.push([Math.sin(a) * 10.7, Math.cos(a) * 10.7]); } m.flat(O, y0); }
    if (hi) { m.set(...old); for (let i = 0; i < 34; i++) { const a = PI / 2 + PI * (i + 0.5) / 34, s = Math.sin(a), c = Math.cos(a), q = 10.1; m.lathe([[0.36, y0], [0.36, y0 + 0.95]], 6, { cx: s * q, cz: c * q }); } }
    m.set(M.STONE, 0xa3967c, 0.6, 0.36); m.box(-11, y0 - 5, 6, 11, y0 + 1.25, 8.2); m.box(-22, y0 - 5, 13.5, 21, y0 + 0.5, 15); m.box(-23, y0 - 5, 6.5, -14, y0 + 0.9, 7.8); m.box(14, y0 - 5, 6.5, 23, y0 + 0.9, 7.8); m.box(-23, y0 - 5, 7.8, -21.6, y0 + 0.7, 15); m.box(21, y0 - 5, 7.8, 22.4, y0 + 0.7, 15); m.home();
    if (hi) for (let r = 34; r < 80; r += 3.1) for (let a = -1.15; a < 1.15; a += 5.2 / r) { if (rnd(r, a * 9) < 0.45 + 0.35 * smooth(40, 80, r)) continue; const f = a - 0.1, x = 59.3 + Math.sin(f) * r, z = 152 - Math.cos(f) * r, l = 1 + 2.6 * rnd(a * 7, r); if (z < 70) continue; m.at(x, land(x, z), z, -f); m.set(M.STONE, mix([0.42, 0.37, 0.29], [0.55, 0.49, 0.4], rnd(a * 3, r)), 0.4, 0.4); m.box(-l / 2, -1.6, -0.42, l / 2, 0.42, 0.42); m.home(); }
  }
  return m;
}
export const clear = [[-190, -38], [-190, -68], [-168, -84], [-110, -96], [-80, -106], [-30, -101], [20, -96], [60, -78], [128, -22], [152, 6], [146, 62], [96, 62], [96, 174], [26, 174], [26, 131], [-14, 119], [-158, 68], [-160, 82], [-196, 100], [-258, 78], [-258, 18], [-214, -6], [-172, -2], [-156, 30], [-156, 55], [-14, 105], [25, 116], [25, 62], [-20, 58], [-60, 44], [-120, 12], [-166, -22]];
