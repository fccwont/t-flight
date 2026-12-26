// Cirrus SR22 (FlightGear, helijah / Emmanuel Baranger, GPL-2.0-or-later, FGAddon) -> assets/models/sr22.glb (exterior)
// + sr22_pit.glb (cabin, Perspective panel, pedestal, seats) + LICENSE files.
// Changes: outer wing stretched from 11.58 to the real 11.68 m span; the exterior property slots get our own names.
// Cabin: see the second block (another, better FlightGear SR22); screens are drawn by sr22Displays.js.
// Source: _dbg/fgga/Cirrus-SR22, _dbg/cand/sr22t. Usage: node tools/gltf/pack_sr22.mjs [--ext|--pit [--nolight|--quick]]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fitShell } from './fitshell.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fgga/Cirrus-SR22'), MOD = path.join(SRC, 'Models'), INT = path.join(MOD, 'Interior');
const only = process.argv.includes('--ext') ? 'ext' : process.argv.includes('--pit') ? 'pit' : '';
const LIC = 'GPL-2.0-or-later, Emmanuel Baranger (helijah) and FlightGear contributors: Cirrus SR22 (FGAddon), modified for T-Flight';
const convert = (args) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fgga/Cirrus-SR22', '--acdir', 'Cirrus-SR22', ...args, '--license', LIC, ...process.argv.filter((a) => a === '--dump')], { cwd: ROOT, stdio: 'inherit' });
const read = (f) => fs.readFileSync(f, 'latin1').replace(/<!--[\s\S]*?-->/g, '');
const noModels = (s) => s.replace(/<model>[\s\S]*?<\/model>/g, '').replace(/<nasal>[\s\S]*?<\/nasal>/g, '').replace(/<sound>[\s\S]*?<\/sound>/g, '');
const anims = (s, keep) => s.replace(/<animation>[\s\S]*?<\/animation>/g, (a) => (keep(a) ? a : ''));
const PROPS = { 0: 'sr22/doorL', 1: 'sr22/doorR', 5: 'sr22/wheel0', 6: 'sr22/wheel1', 7: 'sr22/wheel2', 9: 'sr22/oleo0', 10: 'sr22/oleo1', 11: 'sr22/oleo2', 12: 'sr22/steer', 13: 'sr22/cargo' };
const own = (s) => s.replace(/sim\/multiplay\/generic\/float\[(\d+)\]/g, (m, i) => PROPS[i] || m);

// rewrites the vertices of an .ac text: f(object name, [x aft, y right, z up]) -> new point
function mapAC(txt, f) {
  const L = txt.split(/\r?\n/); let name = '', loc = [0, 0, 0];
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    if (s.startsWith('OBJECT')) { name = ''; loc = [0, 0, 0]; } else if (s.startsWith('name ')) name = s.slice(6, -1);
    else if (s.startsWith('loc ')) loc = s.slice(4).trim().split(/\s+/).map(Number);
    else if (s.startsWith('numvert ')) {
      const n = +s.slice(8);
      for (let k = 1; k <= n; k++) { const v = L[i + k].trim().split(/\s+/).map(Number), p = f(name, [v[0] + loc[0], -(v[2] + loc[2]), v[1] + loc[1]]); L[i + k] = `${(p[0] - loc[0]).toFixed(6)} ${(p[2] - loc[1]).toFixed(6)} ${(-p[1] - loc[2]).toFixed(6)}`; }
      i += n;
    }
  }
  return L.join('\n');
}

if (only !== 'pit') {
  const span = (y) => { const a = Math.abs(y); return a < 3.6 ? y : Math.sign(y) * (3.6 + ((a - 3.6) * (5.84 - 3.6)) / (5.791 - 3.6)); };
  fs.writeFileSync(path.join(MOD, '_sr22.ac'), mapAC(fs.readFileSync(path.join(MOD, 'sr22.ac'), 'latin1'), (n, p) => (/^(ailes|tipwing|aileron[GD])$/.test(n) ? [p[0], span(p[1]), p[2]] : p)), 'latin1');
  const s = own(anims(noModels(read(path.join(MOD, 'sr22.xml'))), (a) => !/<type>\s*(select|pick|material|noshadow)/.test(a))).replace(/<effect>[\s\S]*?<\/effect>/g, '').replace('sr22.ac', '_sr22.ac')
    .replace(/(<object-name>\s*HeliceComplete\s*<\/object-name>)\s*<condition>[\s\S]*?<\/condition>/, '$1');
  fs.writeFileSync(path.join(MOD, '_sr22.xml'), s, 'latin1');
  convert(['--entry', 'Models/_sr22.xml', '--fgtree', '--noatlas', '^texture', '--separate', String.raw`\|(vitres|fuselage)$`, '--drop', '^[^|]*\\|HDR', '--out', 'assets/models/sr22.glb']);
}
// ---- cabin: the whole SR22T cockpit of Benedikt Wolf (D-ECHO) / bartacruz (GPL-2.0, _dbg/cand/sr22t from github.com/bartacruz/SR22T);
// only its missing side yokes come from the helijah SR22. It fits this exterior as it is (same reference point, same windows).
if (only !== 'ext') {
  const sharp = (await import('sharp')).default, T = path.join(ROOT, '_dbg/cand/sr22t'), TI = path.join(T, 'Models/Interior'), YK = path.join(INT, 'Panel/Instruments/yokes');
  for (const f of ['yoke.ac', 'yoke.xml', 'yoke.png']) fs.copyFileSync(path.join(YK, f), path.join(TI, f));
  // the sheet interior.png is black leather for everything. Same grain, the colours of a delivered SR22: pale headliner and
  // window frames, charcoal side walls and carpet, stone-coloured seats with darker sides
  const L = fs.readFileSync(path.join(TI, 'interior.ac'), 'latin1').split(/\r?\n/), N = 1024, src = await sharp(path.join(TI, 'interior.png')).removeAlpha().raw().toBuffer(), out = Buffer.from(src), zone = new Uint8Array(N * N), high = new Float32Array(N * N), fore = new Float32Array(N * N), lum = (i) => src[i * 3] * 0.3 + src[i * 3 + 1] * 0.59 + src[i * 3 + 2] * 0.11;
  const KIND = { interior: 1, doorLint: 1, doorRint: 1, baggage_door_int: 1, floor: 2, seatFL: 3, seatFR: 3, seatsR: 3 };
  const fill = (P, Z, X, k) => { // polygon as a fan, height and station (x aft) interpolated
    for (let t = 1; t + 1 < P.length; t++) {
      const [A, B, C] = [P[0], P[t], P[t + 1]], d = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); if (Math.abs(d) < 1e-9) continue;
      for (let y = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))); y <= Math.min(N - 1, Math.ceil(Math.max(A[1], B[1], C[1]))); y++) for (let x = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))); x <= Math.min(N - 1, Math.ceil(Math.max(A[0], B[0], C[0]))); x++) {
        const u = ((x + 0.5 - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y + 0.5 - A[1])) / d, v = ((B[0] - A[0]) * (y + 0.5 - A[1]) - (x + 0.5 - A[0]) * (B[1] - A[1])) / d; if (u < -0.02 || v < -0.02 || u + v > 1.02) continue;
        const i = y * N + x; zone[i] = k; high[i] = Z[0] * (1 - u - v) + Z[t] * u + Z[t + 1] * v; fore[i] = X[0] * (1 - u - v) + X[t] * u + X[t + 1] * v;
      }
    }
  };
  let name = '', tex = '', V = [];
  for (let i = 0; i < L.length; i++) {
    const s = L[i]; if (s.startsWith('OBJECT')) name = tex = ''; else if (s.startsWith('name ')) name = s.slice(6, -1); else if (s.startsWith('texture ')) tex = s;
    else if (s.startsWith('numvert ')) { const n = +s.slice(8); V = L.slice(i + 1, i + 1 + n).map((q) => q.trim().split(/\s+/).map(Number)); i += n; }
    else if (s.startsWith('refs ')) { const n = +s.slice(5), R = L.slice(i + 1, i + 1 + n).map((q) => q.trim().split(/\s+/).map(Number)); i += n; if (KIND[name] && /interior\.png/.test(tex)) fill(R.map((r) => [r[1] * N, (1 - r[2]) * N]), R.map((r) => V[r[0]][1]), R.map((r) => V[r[0]][0]), KIND[name]); }
  }
  const roof = (x, y) => x < 0.45 * N && y > 0.39 * N && y < 0.56 * N, SILL = 0.165, mean = [0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0];
  const front = (x, y) => (x > 0.795 * N && y < 0.69 * N && y > 0.39 * N) || (x > 0.235 * N && x < 0.405 * N && y > 0.55 * N), col = new Float32Array(N * N * 3), done = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) if (zone[i]) { mean[zone[i]] += lum(i); cnt[zone[i]]++; } for (let k = 1; k < 4; k++) mean[k] /= cnt[k] || 1;
  const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * Math.max(0, Math.min(1, t)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, k = zone[i]; if (!k) continue; const l = Math.max(0.5, Math.min(1.5, lum(i) / mean[k])); let c, g;
    if (k === 2) { c = [66, 66, 68]; g = 0.6; } else if (k === 3) { c = front(x, y) ? [172, 160, 144] : [112, 104, 95]; g = 0.3; }
    else if (roof(x, y)) { c = [206, 202, 194]; g = 0.22; }
    else { // side walls: charcoal below the sill, pale above; ahead of the panel dark up to the windscreen, or it would mirror in the glass
      const nose = fore[i] < -1.9, sill = nose ? 0.36 : SILL, t = (high[i] - sill) / 0.006; c = mix(nose ? [48, 48, 50] : [94, 92, 90], [198, 194, 186], t); g = mix([0.45], [0.22], t)[0]; if (!nose && Math.abs(high[i] - SILL + 0.006) < 0.007) c = [38, 38, 39];
    } // (dark trim strip under the sill)
    for (let q = 0; q < 3; q++) col[i * 3 + q] = c[q] * (1 - g + g * l); done[i] = 1;
  }
  for (let pass = 0; pass < 8; pass++) { const add = []; for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const i = y * N + x; if (done[i] || y > 0.74 * N && x > 0.21 * N) continue; for (const j of [i - 1, i + 1, i - N, i + N]) if (done[j]) { add.push([i, j]); break; } } for (const [i, j] of add) { for (let q = 0; q < 3; q++) col[i * 3 + q] = col[j * 3 + q]; done[i] = 1; } }
  for (let i = 0; i < N * N; i++) if (done[i]) for (let q = 0; q < 3; q++) out[i * 3 + q] = Math.max(0, Math.min(255, col[i * 3 + q]));
  await sharp(out, { raw: { width: N, height: N, channels: 3 } }).png().toFile(path.join(TI, 'cabin_tf.png'));
  // pedals and levers keep the original sheet; the armrest has no texture in the source: black leather, like the console
  let obj = ''; const M = L.slice(); for (let i = 0; i < M.length; i++) { if (M[i].startsWith('name ')) obj = M[i].slice(6, -1); else if (KIND[obj] && M[i].startsWith('texture ')) M[i] = 'texture "cabin_tf.png"'; else if (KIND[obj] === 3 && M[i].startsWith('crease ')) M[i] = 'crease 80.0'; } // folds of the leather: smooth, no single bright facets
  { let on = false, v = []; for (let i = 0; i < M.length; i++) {
    if (M[i].startsWith('OBJECT')) on = false; else if (M[i] === 'name "Cube.004"') { on = true; M[i] += '\ntexture "interior.png"'; } else if (!on) continue;
    else if (M[i].startsWith('numvert ')) { const n = +M[i].slice(8); v = M.slice(i + 1, i + 1 + n).map((q) => q.trim().split(/\s+/).map(Number)); i += n; }
    else if (M[i].startsWith('refs ')) { const n = +M[i].slice(5); for (let k = 1; k <= n; k++) { const q = M[i + k].trim().split(/\s+/), [x, y, z] = v[+q[0]]; M[i + k] = `${q[0]} ${(0.55 + 0.5 * (x + 1.36) + 0.3 * (y + 0.2)).toFixed(5)} ${(0.4 + 0.5 * (z + 0.08) + 0.3 * (y + 0.2)).toFixed(5)}`; } i += n; }
  } }
  // the two models agree to a few centimetres: the lining is drawn in to stay 14 mm inside our own skin and glass
  const fit = await fitShell(path.join(ROOT, 'assets/models/sr22.glb'), { z0: -1.75, z1: 0.75, y: 0.22, gap: 0.014, max: 0.25, skip: /helice|bol|prop|cache|roue|axe|aileron|volet|direction|profondeur/ });
  fs.writeFileSync(path.join(TI, '_interior.ac'), mapAC(M.join('\n'), (nm, p) => { if (!/^(interior|door[LR]int|baggage_door_int)$/.test(nm)) return p; const q = fit([p[1], p[2], p[0]]); return [q[2], q[0], q[1]]; }), 'latin1');
  console.log(`lining: ${fit.stat.moved} of ${fit.stat.seen} points drawn in (up to ${(fit.stat.most * 100).toFixed(1)} cm), ${fit.stat.far} left alone`);
  const mdl = (p, x, y, z, h = 0) => `<model><path>${p}</path><offsets><x-m>${x}</x-m><y-m>${y}</y-m><z-m>${z}</z-m>${h ? `<heading-deg>${h}</heading-deg>` : ''}</offsets></model>`;
  const hinge = (o, p, deg, a, b) => `<animation><type>rotate</type><object-name>${o}</object-name><property>${p}</property><factor>${deg}</factor><axis><x1-m>${a[0]}</x1-m><y1-m>${a[1]}</y1-m><z1-m>${a[2]}</z1-m><x2-m>${b[0]}</x2-m><y2-m>${b[1]}</y2-m><z2-m>${b[2]}</z2-m></axis></animation>`;
  const raw = fs.readFileSync(path.join(TI, 'interior.xml'), 'latin1').replace(/<!--[\s\S]*?-->/g, ''), keepM = [...raw.matchAll(/<model>[\s\S]*?<\/model>/g)].map((m) => m[0]).filter((m) => !/pilot/i.test(m));
  const s = noModels(raw).replace(/<effect>[\s\S]*?<\/effect>/g, '').replace('interior.ac', '_interior.ac').replace('</PropertyList>', [...keepM, mdl('yoke.xml', -1.8, -0.517, -0.022), mdl('yoke.xml', -1.8, 0.517, -0.022),
    hinge('doorLint', 'sr22/doorL', -60, [-1.82704, -0.63497, 0.02232], [-1.52065, -0.21593, 0.63117]), hinge('doorRint', 'sr22/doorR', -60, [-1.52065, 0.21593, 0.63117], [-1.82704, 0.63497, 0.02232]), hinge('baggage_door_int', 'sr22/cargo', -90, [0.03508, -0.56316, -0.31176], [0.05461, -0.56892, -0.06013])].join('\n') + '\n</PropertyList>');
  fs.writeFileSync(path.join(TI, '_interior.xml'), s, 'latin1');
  execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/cand/sr22t', '--acdir', 'SR22T', '--entry', 'Models/Interior/_interior.xml', '--nested-scope', '--noatlas', '^(cabin_tf|panel|panel_parts|interior|yoke)\\.png$',
    '--drop', String.raw`^[^|]*\|(intwindow.*|Screen\d|ai\.screen|alt\.screen)$`, '--out', '_dbg/sr22_pit_raw.glb', '--license', 'GPL-2.0, Cirrus SR22T for FlightGear by Benedikt Wolf (D-ECHO) and contributors; side yokes Emmanuel Baranger; modified for T-Flight'], { cwd: ROOT, stdio: 'inherit' });
  if (!process.argv.includes('--nolight')) execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), '_dbg/sr22_pit_raw.glb', 'assets/models/sr22_pit.glb', '--eye', '-0.3,0.48,-1.25', '--eye', '0.3,0.48,-1.25', '--eye', '-0.33,0.42,-0.2', '--blockers', 'assets/models/sr22.glb@0,0,0', ...(process.argv.includes('--quick') ? ['--rays', '32', '--bounces', '3'] : [])], { cwd: ROOT, stdio: 'inherit' });
}
const lic = (f, text, what) => fs.writeFileSync(path.join(ROOT, `assets/models/${f}-LICENSE.txt`), `assets/models/${f}.glb\n${text}Changes (December 2026, tools/gltf/pack_sr22.mjs = the complete modification script): ${what}${end}`), end = 'converted to glTF.\nLicence: GNU General Public License v2 or later, https://www.gnu.org/licenses/old-licenses/gpl-2.0.html\nNot an official Cirrus product.\n';
lic('sr22', `Cirrus SR22 exterior, a modified version of the FlightGear "Cirrus-SR22" (FGAddon,
https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Cirrus-SR22/),
(c) 2013-2024 Emmanuel Baranger (helijah) and the FlightGear contributors.
`, 'wing span corrected to 11.68 m, ');
lic('sr22_pit', `Cirrus SR22 cockpit and cabin, a modified version of the FlightGear "SR22T" by Benedikt Wolf (D-ECHO) and contributors
(https://github.com/bartacruz/SR22T); side yokes from the FlightGear "Cirrus-SR22" (FGAddon) by Emmanuel Baranger (helijah).
`, 'fitted into the exterior model, trim colours repainted, daylight baked per vertex, display contents redrawn, ');
