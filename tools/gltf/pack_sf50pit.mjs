// Cirrus Vision SF50 cabin -> assets/models/sf50_pit.glb + LICENSE.
// Nobody has released an SF50 for FlightGear. Dash, pedestal, levers, switches, pedals, armrest and all seats come from the
// FlightGear Cirrus SR22T by Benedikt Wolf (D-ECHO) and contributors (GPL-2.0, _dbg/cand/sr22t), the side yokes from the
// FlightGear Cirrus SR22 by Emmanuel Baranger. Own work: the lining (offset of the fuselage loft in sf50/shape.mjs, same window
// outlines), housings of the two wide displays and three touch controllers, gear handle; labels rewritten for a jet.
// Frame of the file = pit frame of the SR22T (x right, y up, z aft); station frame of the exterior = pit + (0, DY, DS).
// Run pack_sr22.mjs first (it paints cabin_tf.png). Usage: node tools/gltf/pack_sf50pit.mjs [--nolight|--quick]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, mergeDocuments, unpartition, prune } from '@gltf-transform/functions';
import { mapAC, polys, join as joinAC } from './acedit.mjs';
import { V, clamp, smooth, mix, mesh, vert, surface, append, join, xform, flip, mirrorX, split, rim, inset, lathe, rod, tube, rbox, boundary } from './sf50/geom.mjs';
import * as S from './sf50/shape.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), A = path.join(ROOT, '_dbg/cand/sr22t/Models/Interior'), W = path.join(ROOT, '_dbg/cand/sf50src'), B = path.join(W, 'Models/Interior');
const DY = 1.43, DS = 3.86, D = 0.042, FL = 0.93, TAU = Math.PI * 2; // lining depth, cabin floor (station Y)
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
fs.rmSync(W, { recursive: true, force: true }); fs.mkdirSync(path.join(B, 'Instruments'), { recursive: true });
for (const f of ['interior.png', 'cabin_tf.png', 'GMA350.png', 'GMC305.png', 'yoke.ac', 'yoke.xml', 'yoke.png']) fs.copyFileSync(path.join(A, f), path.join(B, f));
fs.cpSync(path.join(A, 'Instruments/MD302'), path.join(B, 'Instruments/MD302'), { recursive: true });

// ============================================================== labels
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
async function paint(name, k, { patches = [], svg = '', scale = 1, edit }) { // k = picture units per 1/1000 of the sheet
  let im = sharp(path.join(A, name)).ensureAlpha(); const md = await im.metadata(), w = md.width * scale, h = md.height * scale; if (scale !== 1) im = im.resize(w, h, { kernel: 'lanczos3' });
  let buf = await im.raw().toBuffer(); if (edit) edit(buf, w, h); const u = w / 1000, base = () => sharp(buf, { raw: { width: w, height: h, channels: 4 } }), over = [];
  for (const [[sx, sy, sw, sh], [x, y, ww, hh]] of patches) { // clean piece of the same sheet laid over old text (mirrored tiles, no visible repeat)
    const tile = await base().extract({ left: Math.round(sx * u), top: Math.round(sy * u), width: Math.round(sw * u), height: Math.round(sh * u) }).png().toBuffer();
    for (let a = 0, i = 0; a < hh; a += sh, i++) for (let b = 0, j = 0; b < ww; b += sw, j++) { const cw = Math.round(Math.min(sw, ww - b) * u), ch = Math.round(Math.min(sh, hh - a) * u); let t = sharp(tile); if (i % 2) t = t.flip(); if (j % 2) t = t.flop(); over.push({ input: await sharp(await t.toBuffer()).extract({ left: 0, top: 0, width: Math.max(1, cw), height: Math.max(1, ch) }).toBuffer(), left: Math.round((x + b) * u), top: Math.round((y + a) * u) }); }
  }
  over.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1000 1000"><g font-family="DejaVu Sans, Verdana, Arial, sans-serif" fill="#fff" text-anchor="middle">${svg}</g></svg>`), left: 0, top: 0 });
  await base().composite(over).png().toFile(path.join(B, name));
}
const T = (x, y, s, size, o = '') => `<text x="${x}" y="${y}" font-size="${size}" ${o}>${esc(s)}</text>`;
{
  const carbon = [18, 535, 196, 145], quad = [348, 622, 170, 98], bold = 'font-weight="700"', logo = (x, y, c, bg) => `<circle cx="${x}" cy="${y}" r="37" fill="${bg}" stroke="${c}" stroke-width="3"/><circle cx="${x}" cy="${y}" r="32" fill="none" stroke="${c}" stroke-width="1.2"/><text x="${x}" y="${y + 7}" font-size="20" font-weight="700" fill="${c}">SF50</text>`;
  await paint('panel_parts.png', 1, {
    patches: [[carbon, [27, 424, 299, 97]], [carbon, [150, 107, 168, 42]], [quad, [598, 332, 80, 292]], [quad, [368, 428, 134, 56]], [quad, [446, 490, 60, 128]], [quad, [366, 722, 62, 62]], [quad, [584, 722, 60, 62]], [quad, [572, 878, 68, 46]], [quad, [424, 926, 172, 24]]],
    svg: T(232, 126, 'MANEUVERING', 14.5, bold) + T(232, 143.5, 'SPEED: Vo 150 KIAS', 14.5, bold)
      + T(177, 441, 'MAX ALTITUDE 31,000 FT', 14.5, bold) + T(177, 460, 'Vmo 250 KIAS    Mmo 0.53', 14.5, bold) + T(177, 479, 'Vle / Vlo 210 KIAS', 14.5, bold) + T(177, 498, 'CAPS BELOW 140 KIAS', 14.5, bold)
      + logo(255, 727, '#e8e8e8', '#262626') + logo(298.5, 848, '#1a1a1a', '#b9b9b9')
      + '<rect x="896" y="119" width="58" height="15" fill="#3d3d3d"/><rect x="866" y="169" width="58" height="15" fill="#3d3d3d"/>' + T(925, 131, '190 KIAS', 10.5) + T(895, 181, '150 KIAS', 10.5)
      + T(435, 443, 'ENGINE IGNITION', 11) + T(435, 455, 'ON FOR TAKE-OFF, LANDING,', 9.4) + T(435, 466.5, 'HEAVY RAIN AND ICING', 9.4) + T(470, 504, 'ON', 11) + T(470, 552, 'IGN', 11) + T(474, 600, 'AUTO', 11)
      + T(398, 757, 'RUN', 17, bold) + T(614, 757, 'START', 17, bold) + '<rect x="384" y="884" width="59.5" height="35" rx="5" fill="#f00"/>' + T(413.7, 908.5, 'STOP', 18) + T(510, 942, 'E N G I N E', 13, bold),
  });
  const box = (x0, y0, x1, y1) => `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="5" fill="#0a0a0a" stroke="#e6e6e6" stroke-width="1.6"/>`, dash = (y, s, x0, x1, xm, w) => `<path d="M${x0} ${y - 3.6}H${xm - w}M${xm + w} ${y - 3.6}H${x1}" stroke="#fff" stroke-width="1.1"/>` + T(xm, y, s, 11);
  await paint('interior_placards.png', 1, { scale: 2, svg:
    box(196.4, 1.4, 412.6, 35.6) + [['BAT', 221], ['GEN1', 264], ['GEN2', 305], ['FUEL', 343]].map(([s, x]) => T(x, 18.4, s, 11)).join('') + T(387, 18, 'AVIONICS', 8.6) + dash(31.5, 'MASTER', 221, 345, 282, 26)
    + box(196.4, 77, 364.6, 110.6) + [['NAV', 217], ['STROBE', 261], ['LAND', 311], ['TAXI', 346]].map(([s, x]) => T(x, 93.6, s, 10.6)).join('') + dash(106.6, 'EXTERIOR LIGHTS', 211, 350, 281, 52)
    + box(368.4, 76.4, 409.8, 110.8) + T(389, 91.6, 'PROBE', 10) + T(389, 104, 'HEAT', 10.6) + box(196, 113.6, 284.6, 127) + T(218, 124.2, 'ON', 10.6) + T(259, 124.2, 'MUTE', 10.6) + box(287.6, 114.6, 357.6, 138) + T(305, 124.6, 'BCN', 9.4) + T(338, 124.6, 'HORN', 9.4) + T(322, 135.4, 'LIGHT      GEAR', 8.6)
    + '<rect x="424" y="44.6" width="50" height="13.6" fill="#171717"/><rect x="418" y="101" width="62" height="12.4" fill="#171717"/>' + T(446, 55.4, 'CABIN', 11) + T(446, 111, 'PANEL', 11) }); // the two dimmers
  // the light metal of the SR22 panel becomes the dark grey of the jet
  await paint('panel.png', 1, { edit: (b) => { for (let i = 0; i < b.length; i += 4) { const l = b[i] * 0.3 + b[i + 1] * 0.59 + b[i + 2] * 0.11; if (l > 70) { const v = clamp(58 + (l - 158) * 0.42, 24, 96), k = clamp((l - 70) / 40, 0, 1); for (let q = 0; q < 3; q++) b[i + q] = b[i + q] * (1 - k) + v * [1, 1.01, 1.03][q] * k; } } } });
}

// ============================================================== the FlightGear parts
const inside = (x, y, z, gap) => { // [right, up, aft] of the pit frame, drawn in towards the section centre until it is `gap` inside our skin
  const s = z + DS, Y = y + DY, ym = S.yMid(s), up = Y > ym, h = (up ? S.yTop(s) - ym : ym - S.yBot(s)) - gap, w = S.wHalf(s) - gap, n = up ? S.nTop(s) : S.nBot(s), k = Math.pow(Math.pow(Math.abs(x) / w, n) + Math.pow(Math.abs(Y - ym) / h, n), 1 / n);
  return k <= 1 ? [x, y, z] : [x / k, ym + (Y - ym) / k - DY, z];
};
const REAR = [[-0.46, -0.24, 1], [0.46, -0.24, 1], [0, 0.03, 0.94], [-0.27, 0.72, 0.86], [0.27, 0.72, 0.86]], SEATY = -0.443; // more seats: x, z of the middle, size
{
  const src = polys(fs.readFileSync(path.join(A, 'interior.ac'), 'latin1')), drop = /^(interior|door[LR]int|baggage_door_int|floor|seatsR|intwindow.*|ignition_.*|start|mixture|FmsInner|FmsOuter|Range|CRS|Vol|Plane\.004|Plane\.005|Plane\.003|Circle\.002x)$/;
  const L = src.list.filter((o) => !drop.test(o.name) && !/^texture "?keyboard/m.test(o.text)), seat = L.find((o) => o.name === 'seatFL');
  for (const o of L) if (/^seatF[LR]$/.test(o.name)) o.text = o.text.replace(/^texture .*$/m, 'texture "cabin_tf.png"').replace(/^crease .*$/m, 'crease 80.0'); // folds of the leather: smooth, no single bright facets
  REAR.forEach((_, i) => L.push({ name: 'seatX' + i, text: seat.text.replace('name "seatFL"', `name "seatX${i}"`) }));
  const arm = L.find((o) => o.name === 'Cube.004'); { // the armrest has no texture in the source: black leather
    const q = arm.text.split('\n'); let v = []; for (let i = 0; i < q.length; i++) { if (q[i].startsWith('name ')) q[i] += '\ntexture "interior.png"'; else if (q[i].startsWith('numvert ')) { const n = +q[i].slice(8); v = q.slice(i + 1, i + 1 + n).map((s) => s.trim().split(/\s+/).map(Number)); i += n; } else if (q[i].startsWith('refs ')) { const n = +q[i].slice(5); for (let k = 1; k <= n; k++) { const r = q[i + k].trim().split(/\s+/), [x, y, z] = v[+r[0]]; q[i + k] = `${r[0]} ${(0.55 + 0.5 * (x + 1.36) + 0.3 * (y + 0.2)).toFixed(5)} ${(0.4 + 0.5 * (z + 0.08) + 0.3 * (y + 0.2)).toFixed(5)}`; } i += n; } } arm.text = q.join('\n');
  }
  const wide = (x) => { const a = Math.abs(x); return a < 0.555 ? x : Math.sign(x) * (0.555 + (a - 0.555) * 2.7); }; // the jet is 0.2 m wider: only the plain ends of the dash grow
  const SM = [-0.325, -1.246]; // middle of the source's left seat (x, z), its lowest point -0.393
  const txt = mapAC(joinAC({ head: src.head, list: L }), (n, [xa, r, up]) => {
    if (n === 'panel' || n === 'shell') { const [x, y, z] = inside(wide(r), up, xa, 0.05); return [z, x, y]; }
    if (n === 'seatFL' || n === 'seatFR') return [xa, r + (n === 'seatFL' ? -0.06 : 0.06), up + SEATY + 0.393];
    const m = /^seatX(\d)$/.exec(n); if (m) { const [X, Z, k] = REAR[+m[1]]; return [Z + (xa - SM[1]) * k, X + (r - SM[0]) * k, SEATY + (up + 0.393) * k]; }
    return [xa, r, up];
  });
  fs.writeFileSync(path.join(B, '_sf50.ac'), txt, 'latin1');
  const xml = fs.readFileSync(path.join(A, 'interior.xml'), 'latin1').replace(/<!--[\s\S]*?-->/g, '').replace(/<model>[\s\S]*?<\/model>/g, '').replace(/<nasal>[\s\S]*?<\/nasal>/g, '').replace(/<sound>[\s\S]*?<\/sound>/g, '').replace(/<effect>[\s\S]*?<\/effect>/g, '').replace('interior.ac', '_sf50.ac');
  const mdl = (p, x, y, z, h = 0, t = 0) => `<model><path>${p}</path><offsets><x-m>${x}</x-m><y-m>${y}</y-m><z-m>${z}</z-m><heading-deg>${h}</heading-deg><pitch-deg>${t}</pitch-deg></offsets></model>`;
  const rocker = (o, p) => `<animation><type>rotate</type><object-name>${o}</object-name><property>${p}</property><factor>-30</factor><center><x-m>-1.94728</x-m><z-m>0.04713</z-m></center><axis><x>0</x><y>1</y><z>0</z></axis></animation>`; // the source leaves these three fixed
  fs.writeFileSync(path.join(B, '_sf50.xml'), xml.replace('</PropertyList>', [mdl('Instruments/MD302/MD302.xml', -1.884, 0.36, -0.035, -8, -3), mdl('yoke.xml', -1.8, -0.517, -0.022), mdl('yoke.xml', -1.8, 0.517, -0.022), rocker('ice_switch', 'sf50/taxi-pos'), rocker('iceprotect', 'sf50/beacon-pos'), rocker('iceprotect_lvl', 'sf50/horn-pos')].join('\n') + '\n</PropertyList>'), 'latin1');
}
const FG = path.join(ROOT, '_dbg/sf50_fg.glb'), RAW = path.join(ROOT, '_dbg/sf50_pit_raw.glb'), OUT = path.join(ROOT, 'assets/models/sf50_pit.glb');
execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', rel(W), '--acdir', 'SR22T', '--entry', 'Models/Interior/_sf50.xml', '--nested-scope', '--noatlas', '^(cabin_tf|panel|panel_parts|interior|yoke)\\.png$', '--drop', String.raw`^[^|]*\|(ai\.screen|alt\.screen)$`, '--out', rel(FG), '--license', 'GPL-2.0, see sf50_pit-LICENSE.txt'], { cwd: ROOT, stdio: 'inherit' });

// ============================================================== own parts
const stat = [], nodes = [], range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
const toPit = (m) => xform(m, (p) => [p[0], p[1] - DY, p[2] - DS]);
const addS = (mat, ...ms) => stat.push(...ms.map((m) => [mat, toPit(m)])), add = (mat, ...ms) => stat.push(...ms.map((m) => [mat, m])); // station frame / pit frame
const both = (f) => { f(1, (m) => m); f(-1, mirrorX); }, pick = (m, f) => { const [a, b] = split(m, f); return { inn: a, out: b }; };
const inX = (s, Y) => Math.max(0, S.fusX(s, Y) - D * 1.05), S0 = 1.3, S1 = 4.96;
{ // lining: the fuselage loft moved inwards
  const shell0 = pick(surface([...range(S0, S1, 112)], range(0, TAU, 152), (s, p) => S.fus(s, p), { uv: (s, p) => [s, p] }), S.winF).out, lining = (m) => flip(inset(m, D)), atGlass = (p) => S.winF(p) < 0.004;
  const rev = rim(shell0, D, atGlass); addS('trim', rev, flip(rev)); // window reveals
  const lip = mesh(); for (const [a, b] of boundary(shell0)) { if (!atGlass(shell0.P[a]) || !atGlass(shell0.P[b])) continue; const P = V.sub(shell0.P[a], V.mul(shell0.N[a], D)), Q = V.sub(shell0.P[b], V.mul(shell0.N[b], D)), e = V.mul(V.norm(V.sub(Q, P)), 0.0025); append(lip, tube([V.sub(P, e), V.add(Q, e)], 0.007, 5, 1, { caps: false })); } addS('gasket', lip);
  const up = pick(shell0, (p) => 1.5 - p[1]), strip = pick(up.out, (p) => 1.462 - p[1]);
  addS('headliner', lining(up.inn)); addS('gloss', lining(strip.inn)); addS('sidewall', lining(pick(strip.out, (p) => FL - 0.02 - p[1]).inn));
  let q = [[2.70, 2.17], [2.80, 2.215], [3.08, 2.215], [3.28, 2.14], [3.36, 1.98], [3.35, 1.80], [3.25, 1.42], [3.17, 0.97], [2.41, 0.97], [2.49, 1.42], [2.62, 1.98]]; // cabin door seam
  for (let k = 0; k < 3; k++) q = q.flatMap((a, n) => { const b = q[(n + 1) % q.length]; return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]]; });
  const P = q.concat([q[0]]).map(([s, Y]) => { const k = (S.fusX(s, Y + 0.01) - S.fusX(s, Y - 0.01)) / 0.02; return [-(S.fusX(s, Y) - (D + 0.001) * Math.sqrt(1 + k * k)), Y, s]; }); for (let k = 0; k < P.length - 1; k++) addS('gasket', rod(P[k], P[k + 1], 0.0022, 0.0022, 5));
  addS('carpet', surface(range(1.42, S1, 60), range(-1, 1, 12), (s, t) => [t * inX(s, FL), FL, s], { normal: () => [0, 1, 0], uv: (s, t) => [s, t] }));
  const wall = (s0, k, y1, n) => { const m = surface(range(FL, y1, 20), range(-1, 1, 14), (Y, t) => [t * inX(s0, Y), Y, s0 + (Y - FL) * k], { normal: () => n, uv: (s, t) => [s, t] }); return join(m, flip(xform(m, (p) => p, (v) => V.mul(v, -1)))); };
  addS('carpetD', wall(1.44, 0.02, 1.62, [0, 0, 1])); addS('headliner', wall(S1 - 0.005, 0, S.yTop(S1) - D, [0, 0, -1]));
  // overhead spine with reading lights
  const roof = (x, s) => S.yMid(s) + (S.yTop(s) - S.yMid(s)) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / S.wHalf(s), S.nTop(s))), 1 / S.nTop(s)) - D;
  const m = surface(range(2.92, 4.85, 50), range(0.02, Math.PI - 0.02, 12), (s, a) => { const h = 0.02 * smooth(2.92, 3.05, s) * smooth(4.85, 4.7, s), x = 0.085 * Math.cos(a); return [x, roof(x, s) - h * Math.sqrt(Math.max(0, Math.sin(a))) + 0.001, s]; }, {}); addS('headliner', m.N[300][1] > 0 ? flip(m) : m);
  for (const s of [3.15, 3.6, 4.0, 4.4]) both((sg, M) => { const c = [0.045, roof(0.045, s) - 0.012, s]; addS('metalK', M(lathe([[0, 0.016], [0.012, 0.018], [0.018, 0.016], [0.018, 0.013]], c, [0, -1, 0], 20))); addS('lamp', M(lathe([[0.012, 0.013], [0.014, 0]], c, [0, -1, 0], 16))); });
  // black shelf between the dash and the foot of the windscreen
  const skinY = (x, s) => S.yMid(s) + (S.yTop(s) - S.yMid(s)) * Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x) / S.wHalf(s)), S.nTop(s))), 1 / S.nTop(s));
  let c = surface(range(1.34, 1.66, 14), range(-0.97, 0.97, 40), (s, t) => { const x = t * inX(s, 1.45); return [x, Math.min(1.70, skinY(x, s) - 0.052), s]; }, {}); if (c.N[300][1] < 0) c = flip(c); addS('dashTop', c);
  // armrests along the walls
  const superE = (a, n) => { const C = Math.cos(a), Q = Math.sin(a); return [Math.sign(C) * Math.pow(Math.abs(C), 2 / n), Math.sign(Q) * Math.pow(Math.abs(Q), 2 / n)]; }, orient = (o, test) => { let d = 0; for (let i = 0; i < o.P.length; i++) d += V.dot(o.N[i], test(o.P[i])); return d < 0 ? flip(o) : o; };
  both((sg, M) => {
    addS('pad', M(orient(surface(range(2.30, 3.12, 40), range(0, TAU, 30), (s, a) => { const e = superE(a, 5), end = Math.sqrt(Math.max(0.0004, (1 - clamp((s - 3.06) / 0.06, 0, 1) ** 2) * (1 - clamp((2.34 - s) / 0.04, 0, 1) ** 2))); return [inX(s, 1.2) - 0.04 + 0.075 * (0.6 + 0.4 * end) * (end > 0.03 ? 1 : 0) * e[0], 1.225 + 0.026 * e[1] * end, s]; }), (p) => [0, p[1] - 1.225, 0])));
    addS('sidewall', M(orient(surface(range(2.34, 3.08, 20), range(0, 1, 6), (s, t) => [inX(s, 1.2) - 0.1 + 0.02 * t, mix(FL, 1.21, t), s]), () => [-1, 0, 0])));
  });
}
// ---- on the dash (pit frame)
const plate = (c, w, h, r, d, n, u, mat) => { const x = V.norm(V.cross(u, n)), m = rbox([w, h, d], [0, 0, 0], r, 3), R = (q) => V.add(V.add(V.mul(x, q[0]), V.mul(u, q[1])), V.mul(n, q[2])); return [mat, xform(m, (p) => V.add(c, R(p)), R)]; };
const quad = (c, w, h, n, u) => { const x = V.norm(V.cross(u, n)), m = mesh(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vert(m, V.add(c, V.add(V.mul(x, (a * w) / 2), V.mul(u, (b * h) / 2))), n, [(a + 1) / 2, (1 - b) / 2]); m.I.push(0, 1, 2, 0, 2, 3); return m; };
const node = (name, pivot, prims, o = {}) => nodes.push({ name, pivot, prims: prims.map(([k, m]) => [k, xform(m, (p) => V.sub(p, pivot))]), ...o });
const at = (c, n, u) => { const x = V.norm(V.cross(u, n)); return (a, b, d) => V.add(c, V.add(V.add(V.mul(x, a), V.mul(u, b)), V.mul(n, d))); };
const rad = Math.PI / 180;
for (const [name, c, ang] of [['scrPFD', [-0.295, 0.185, -1.976], 0], ['scrMFD', [0.0705, 0.185, -1.9595], -5.1]]) { // two wide displays with a row of keys below the glass
  const n = [Math.sin(ang * rad), 0, Math.cos(ang * rad)], u = [0, 1, 0], P = at(c, n, u), w = 0.312, h = 0.196;
  stat.push(plate(P(0, 0, 0), w + 0.032, h + 0.034, 0.007, 0.02, n, u, 'bezel')); node(name, P(0, 0.002, 0.0103), [['screen', quad(P(0, 0.002, 0.0103), w, h, n, u)]], { screen: true });
  for (let i = 0; i < 12; i++) stat.push(plate(P(-w / 2 + (w * (i + 0.5)) / 12, -h / 2 - 0.0066, 0.0105), 0.0155, 0.0062, 0.0014, 0.004, n, u, 'key'));
}
{ // three touch controllers: two on the lower dash, one on the pedestal in place of the keyboard
  const place = (i, c, tilt, w) => {
    const n = [0, Math.sin(tilt * rad), Math.cos(tilt * rad)], u = [0, Math.cos(tilt * rad), -Math.sin(tilt * rad)], P = at(c, n, u), sw = 0.134, sh = 0.0806, x0 = -(w - sw) / 2 + 0.0075;
    stat.push(plate(P(0, 0, -0.012), w, sh + 0.016, 0.006, 0.034, n, u, 'bezel')); node(`scrGTC${i}`, P(x0, 0, 0.0054), [['screen', quad(P(x0, 0, 0.0054), sw, sh, n, u)]], { screen: true });
    const kx = w / 2 - 0.0135; node(`gtcKnob${i}`, P(kx, 0.024, 0.005), [['knob', lathe([[0, 0.0098], [0.010, 0.0098], [0.012, 0.009], [0.012, 0.0062], [0.02, 0.006], [0.0215, 0.0048], [0.0215, 0]], P(kx, 0.024, 0.005), n, 24)]], { fg: [] });
    for (let j = 0; j < 3; j++) stat.push(plate(P(kx, 0.003 - j * 0.0155, 0.006), 0.0165, 0.0095, 0.0018, 0.005, n, u, 'key'));
  };
  place(1, [-0.4, -0.04, -1.874], 20, 0.166); place(2, [-0.229, -0.04, -1.874], 20, 0.166); place(3, [0, 0.026, -1.857], 32.8, 0.164);
}
{ // landing gear handle (wheel knob) in its slot, right of the pedestal; the three greens are lit at run time
  const n = [0, 0, 1], u = [0, 1, 0], c = [0.215, -0.036, -1.886], P = at(c, n, u), pv = P(0, 0.004, -0.028), e = P(0, -0.016, 0.046);
  stat.push(plate(P(0, 0, 0), 0.058, 0.118, 0.006, 0.01, n, u, 'bezel'), plate(P(0, -0.012, 0.0045), 0.014, 0.078, 0.003, 0.003, n, u, 'black'));
  node('gearLever', [0, 0, 0], [['metalK', rod(pv, e, 0.0045, 0.004, 12)], ['white', lathe([[-0.009, 0.006], [-0.009, 0.013], [-0.006, 0.0165], [0.006, 0.0165], [0.009, 0.013], [0.009, 0.006]], e, [1, 0, 0], 28)], ['gasket', lathe([[-0.0095, 0], [-0.0095, 0.0065], [0.0095, 0.0065], [0.0095, 0]], e, [1, 0, 0], 20)]], { fg: [{ t: 'rotate', p: 'sf50/gear-pos', f: -50, c: pv, a: [1, 0, 0], objs: ['gearLever'] }] });
  for (let i = 0; i < 3; i++) { const q = P(i ? (i === 1 ? -0.017 : 0.017) : 0, i ? 0.037 : 0.049, 0.005); node(`gearLt${i}`, q, [['ledG', lathe([[0, 0.0042], [0.003, 0.0038], [0.0042, 0]], q, n, 14)]], { screen: true }); }
}
for (const x of [-0.517, 0.517]) add('black', lathe([[-0.012, 0.043], [-0.012, 0]], [x, -0.022, -1.884], [0, 0, 1], 28)); // behind the yoke openings
for (const [x, z, k] of [[-0.385, -1.246, 1], [0.385, -1.246, 1], ...REAR]) for (const o of [-0.17, 0.17]) add('metalK', rbox([0.034, 0.075, 0.5 * k], [x + o * k, FL - DY + 0.034, z + 0.02], 0.006)); // seat rails

// ============================================================== write: own parts join the converted file
const doc = new Document(); doc.createBuffer(); const scene = doc.createScene('jet');
const M = {
  headliner: [[0.56, 0.545, 0.51], 0.95], sidewall: [[0.36, 0.345, 0.32], 0.7], trim: [[0.46, 0.45, 0.42], 0.8], gasket: [[0.018, 0.018, 0.019], 0.6], gloss: [[0.016, 0.016, 0.018], 0.16], carpet: [[0.075, 0.075, 0.077], 1], carpetD: [[0.03, 0.03, 0.032], 1], dashTop: [[0.03, 0.03, 0.032], 0.88],
  pad: [[0.05, 0.049, 0.048], 0.55], bezel: [[0.022, 0.023, 0.025], 0.42], key: [[0.05, 0.052, 0.055], 0.5], knob: [[0.03, 0.031, 0.033], 0.45], screen: [[0.004, 0.004, 0.005], 0.12], black: [[0.006, 0.006, 0.006], 0.9], metalK: [[0.3, 0.31, 0.32], 0.42, 0.7], white: [[0.78, 0.78, 0.76], 0.45], lamp: [[0.9, 0.88, 0.82], 0.3], ledG: [[0.02, 0.10, 0.03], 0.25],
};
const mats = {}; for (const [k, [c, r, m = 0]] of Object.entries(M)) mats[k] = doc.createMaterial(k).setBaseColorFactor([...c, 1]).setRoughnessFactor(r).setMetallicFactor(m);
let tris = 0;
const build = (name, prims) => { const by = new Map(); for (const [k, m] of prims) { if (!m.I.length) continue; if (!mats[k]) throw new Error('material ' + k); if (!by.has(k)) by.set(k, mesh()); append(by.get(k), m); } const G = doc.createMesh(name); for (const [k, m] of by) { if (m.P.some((p) => !p.every(Number.isFinite)) || m.N.some((p) => !p.every(Number.isFinite))) console.warn('NaN in', name, k); tris += m.I.length / 3; const acc = (a, t) => doc.createAccessor().setType(t).setArray(new Float32Array(a.flat())); G.addPrimitive(doc.createPrimitive().setMaterial(mats[k]).setAttribute('POSITION', acc(m.P, 'VEC3')).setAttribute('NORMAL', acc(m.N, 'VEC3')).setAttribute('TEXCOORD_0', k === 'screen' ? acc(m.U, 'VEC2') : null).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.I)))); } return G; };
const gS = doc.createNode('jet-static').setMesh(build('jet-static', stat)), gA = doc.createNode('jet-live'), gQ = doc.createNode('jet-screens'); for (const g of [gS, gA, gQ]) scene.addChild(g);
for (const n of nodes) { const o = doc.createNode(n.name).setTranslation(n.pivot).setMesh(build(n.name, n.prims)); if (n.screen) gQ.addChild(o); else gA.addChild(o.setExtras({ inst: 'jet', obj: n.name, fg: n.fg })); }
await doc.transform(weld());
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), main = await io.read(FG), root = main.getRoot(), sc = root.getDefaultScene() || root.listScenes()[0]; mergeDocuments(main, doc);
const find = (n) => root.listNodes().find((o) => o.getName() === n), animated = find('animated'), statics = find('static'); if (!animated || !statics) throw new Error('unexpected layout of the converted file');
statics.addChild(find('jet-static')); for (const o of find('jet-live').listChildren()) animated.addChild(o); sc.addChild(find('jet-screens')); find('jet-live').dispose(); for (const s of root.listScenes()) if (s !== sc) s.dispose();
root.setDefaultScene(sc); await main.transform(prune({ keepExtras: true, keepLeaves: true, keepAttributes: true }), unpartition()); await io.write(RAW, main);
console.log(`own parts ${tris} tris; ${rel(RAW)} ${(fs.statSync(RAW).size / 1e6).toFixed(1)} MB`);
if (!process.argv.includes('--nolight')) execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), rel(RAW), rel(OUT), '--eye', '-0.385,0.465,-1.2', '--eye', '0.385,0.465,-1.2', '--eye', '-0.3,0.4,-0.1', '--eye', '0.2,0.4,0.6', '--keepcolor', '^(headliner|sidewall|trim|gasket|gloss|carpet|carpetD|dashTop|pad|bezel|key|knob|screen|black|metalK|white|lamp|ledG)$', '--clear', '^gasket$', '--blockers', `assets/models/sf50.glb@0,${-DY},${-DS}`, ...(process.argv.includes('--quick') ? ['--rays', '32', '--bounces', '3'] : [])], { cwd: ROOT, stdio: 'inherit' });
fs.writeFileSync(path.join(ROOT, 'assets/models/sf50_pit-LICENSE.txt'), `assets/models/sf50_pit.glb - Cirrus Vision SF50 cabin
Dash, pedestal, levers, switches, pedals, armrest, seats and standby display: a modified version of the FlightGear "SR22T" by
Benedikt Wolf (D-ECHO) and contributors (https://github.com/bartacruz/SR22T), GNU General Public License version 2.
Side yokes: FlightGear "Cirrus-SR22" (FGAddon) by Emmanuel Baranger (helijah), GNU General Public License version 2 or later.
Lining, display and touch controller housings, gear handle: own model for T-Flight.
Changes (December 2026, tools/gltf/pack_sf50pit.mjs = the complete modification script): fitted into our SF50 exterior, labels
rewritten for a jet, seats copied, piston controls removed, daylight baked per vertex, converted to glTF.
Because it contains those parts, the file as a whole is under the GNU GPL version 2:
https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Not an official Cirrus product.
`);
