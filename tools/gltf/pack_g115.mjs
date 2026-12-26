// Grob G 115E Tutor T.1 (FlightGear, helijah / Emmanuel Baranger, panel + paint Jon Stockill, GPL-2.0-or-later, FGAddon)
// -> assets/models/g115.glb (exterior) + g115_pit.glb (cabin, panel, instruments, seats, sticks) + LICENSE files.
// Changes: paint redrawn at 4096 px (registration G-BYVZ that belongs to the tail code VZ, roundels, lighter second stripe,
// ventral fin, taken from photographs); three lofted propeller blades (white faces, blue tips, black backs as on the photographs) instead of flat ones; own names for the exterior
// property slots; block cushions left out (own seats in g115Cockpit.js); display contents of the GPS left out (drawn by g115Cockpit.js).
// Source: _dbg/fgga/Grob-G115. Usage: node tools/gltf/pack_g115.mjs [--ext|--pit]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sharp = createRequire(path.join(ROOT, 'tools/gltf/x.js'))('sharp');
const SRC = path.join(ROOT, '_dbg/fgga/Grob-G115'), MOD = path.join(SRC, 'Models'), INT = path.join(MOD, 'Interior');
const only = process.argv.includes('--ext') ? 'ext' : process.argv.includes('--pit') ? 'pit' : '';
const LIC = 'GPL-2.0-or-later, Emmanuel Baranger (helijah), Jon Stockill and FlightGear contributors: Grob G115 (FGAddon), modified for T-Flight';
const convert = (args) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fgga/Grob-G115', '--acdir', 'Grob-G115', ...args, '--license', LIC, ...process.argv.filter((a) => a === '--dump')], { cwd: ROOT, stdio: 'inherit' });
const read = (f) => fs.readFileSync(f, 'latin1').replace(/<!--[\s\S]*?-->/g, '');
const strip = (s) => s.replace(/<nasal>[\s\S]*?<\/nasal>/g, '').replace(/<sound>[\s\S]*?<\/sound>/g, '').replace(/<effect>[\s\S]*?<\/effect>/g, '');
const noModels = (s) => strip(s).replace(/<model>[\s\S]*?<\/model>/g, '');
const anims = (s, keep) => s.replace(/<animation>[\s\S]*?<\/animation>/g, (a) => (keep(a) ? a : ''));
const PROPS = { 0: 'g115/canopy', 5: 'g115/wheel0', 6: 'g115/wheel1', 7: 'g115/wheel2', 9: 'g115/steer', 10: 'g115/oleo0', 11: 'g115/oleo1', 12: 'g115/oleo2' };
const own = (s) => s.replace(/sim\/multiplay\/generic\/float\[(\d+)\]/g, (m, i) => PROPS[i] || m);

// ---- paint: source texture x 2 with the soft markings drawn again as vectors (coordinates: source pixels, 2048 square)
async function paint() {
  const S = 4096, { data: d } = await sharp(path.join(MOD, 'texture.png')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < d.length; i += 3) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]], x = (i / 3) % 2048, y = Math.floor(i / 3 / 2048);
    if (b > 100 && b - r > 44 && b - r < 78 && r > 45 && r < 100 && g > r) { d[i] = 24; d[i + 1] = 100; d[i + 2] = 172; } // second stripe: bright blue
    else if (r > 150 && Math.abs(r - g) < 6 && Math.abs(g - b) < 8 && !(x > 1330 && y < 260)) for (let k = 0; k < 3; k++) d[i + k] = Math.min(250, d[i + k] * 1.07); // gel coat: clean white
  }
  const navy = '#141c5c', R = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${navy}"/><circle cx="${x}" cy="${y}" r="${r * 0.67}" fill="#f2f2f2"/><circle cx="${x}" cy="${y}" r="${r * 0.335}" fill="#c0142c"/>`;
  const reg = (x, y, w, h, c = navy) => { // block letters G-BYVZ, stroke font, cap height h
    const L = { G: 'M10 3 L8 1 H3 L1 3 V11 L3 13 H8 L10 11 V7 H6', '-': 'M1 7 H7', B: 'M1 1 H7.5 L10 3.2 V4.8 L7.5 7 H1 M7.5 7 L10 9.2 V11 L7.5 13 H1 V1', Y: 'M0.5 1 L5.5 7.4 L10.5 1 M5.5 7.4 V13', V: 'M0.5 1 L5.5 13 L10.5 1', Z: 'M1 1 H10 L1 13 H10' }, W = { '-': 8 };
    let u = 0; const p = [...'G-BYVZ'].map((ch) => { const s = `<path transform="translate(${u} 0)" d="${L[ch]}"/>`; u += (W[ch] || 11) + 3.2; return s; }).join(''); u -= 3.2;
    return `<g transform="translate(${x} ${y - h / 2}) scale(${w / u} ${h / 14})" fill="none" stroke="${c}" stroke-width="2.1" stroke-linejoin="miter">${p}</g>`;
  };
  const fin = 'M1522 459 L1600 436 L1880 402 L1906 418 L1956 446 L1956 464 Z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 2048 2048">
    <rect x="1912" y="1568" width="31" height="420" fill="#1d1e20"/><rect x="1943" y="1568" width="36" height="420" fill="#dcdcda"/><rect x="1943" y="1925" width="36" height="63" fill="#1d3f92"/>
    <path d="${fin}" fill="${navy}"/><path d="${fin}" fill="${navy}" transform="translate(2087 463) scale(-1 1)"/>
    ${R(1173.5, 407, 41)}${R(916, 873, 41)}${R(162.5, 1188, 34)}${R(1546.5, 1188, 34)}${R(164.5, 1522.5, 34)}${R(1548, 1522.5, 34)}
    ${reg(1291, 402, 300, 52)}${reg(496, 866, 300, 52)}${reg(1070, 1552, 390, 84, '#15161a')}</svg>`;
  await sharp(d, { raw: { width: 2048, height: 2048, channels: 3 } }).resize(S, S, { kernel: 'lanczos3' }).composite([{ input: Buffer.from(svg) }]).png().toFile(path.join(MOD, 'g115paint.png'));
}

// ---- propeller: Hoffmann HO-V343 style, three wide composite blades (AC3D object, same place and name as the flat one)
function blades() {
  const V = [], F = [], st = [[0.1, 0.034, 0.03, 60], [0.16, 0.046, 0.034, 56], [0.24, 0.083, 0.028, 48], [0.36, 0.112, 0.021, 38], [0.5, 0.118, 0.016, 30], [0.64, 0.111, 0.013, 25], [0.76, 0.096, 0.01, 21.5], [0.85, 0.074, 0.008, 19.5], [0.895, 0.045, 0.006, 18.5], [0.91, 0.012, 0.003, 18]], N = 20;
  for (let b = 0; b < 3; b++) {
    const A = (b * 2 * Math.PI) / 3 + 0.35, base = V.length;
    for (const [r, c, t, tw] of st) for (let i = 0; i < N; i++) {
      const a = (i / N) * 2 * Math.PI, k = Math.cos(a), rnd = Math.max(0, 1 - (r - 0.1) / 0.12), cx = k * c * 0.5, cy = Math.sin(a) * t * 0.5 * (rnd + (1 - rnd) * (0.72 + 0.45 * k)), w = (tw * Math.PI) / 180;
      const along = cx * Math.cos(w) - cy * Math.sin(w), fore = cx * Math.sin(w) + cy * Math.cos(w); // blade frame: tangential / forward
      const y = r * Math.cos(A) - along * Math.sin(A), z = r * Math.sin(A) + along * Math.cos(A);
      V.push([-3.676 - fore, y - 0.177, z]);
    }
    const v0 = 0.232, v1 = 0.034, tv = (r) => v0 + (v1 - v0) * ((r - 0.1) / 0.81);
    for (let s = 0; s < st.length - 1; s++) for (let i = 0; i < N; i++) { const j = (i + 1) % N, q = [[s, i], [s, j], [s + 1, j], [s + 1, i]]; const u = Math.sin(((i + 0.5) / N) * 2 * Math.PI) > 0 ? 0.956 : 0.9414; F.push(q.map(([a, k]) => [base + a * N + k, u, 1 - (1.0 - tv(st[a][0]))])); }
    F.push(Array.from({ length: N }, (_, i) => [base + (st.length - 1) * N + i, 0.941, v1]));
  }
  return `OBJECT poly\nname "helice"\ntexture "g115paint.png"\ncrease 45.0\nnumvert ${V.length}\n${V.map((v) => v.map((x) => x.toFixed(5)).join(' ')).join('\n')}\nnumsurf ${F.length}\n${F.map((f) => `SURF 0x30\nmat 0\nrefs ${f.length}\n${f.map((r) => `${r[0]} ${r[1]} ${r[2].toFixed(4)}`).join('\n')}`).join('\n')}\nkids 0\n`;
}

if (only !== 'pit') {
  await paint();
  let ac = fs.readFileSync(path.join(MOD, 'g115.ac'), 'latin1').replace(/\r/g, '').replace(/texture "texture\.png"/g, 'texture "g115paint.png"');
  const at = ac.search(/OBJECT poly\nname "helice"/), end = ac.indexOf('kids 0\n', at) + 7; if (at < 0) throw Error('helice');
  const mat = ac.slice(at, end).match(/\nmat (\d+)/)[1]; ac = ac.slice(0, at) + blades().replace(/\nmat 0/g, '\nmat ' + mat) + ac.slice(end);
  fs.writeFileSync(path.join(MOD, '_g115.ac'), ac, 'latin1');
  const s = own(anims(noModels(read(path.join(MOD, 'g115.xml'))), (a) => !/<type>\s*(select|pick|material|noshadow)/.test(a))).replace('g115.ac', '_g115.ac')
    .replace(/(<object-name>\s*HeliceComplete\s*<\/object-name>)\s*<condition>[\s\S]*?<\/condition>/, '$1');
  fs.writeFileSync(path.join(MOD, '_g115.xml'), s, 'latin1');
  convert(['--entry', 'Models/_g115.xml', '--fgtree', '--noatlas', '^g115paint', '--bigtex', '^g115paint', '--separate', String.raw`\|(vitres|verriere|fuselage)$`, '--drop', '^[^|]*\\|HDR', '--out', 'assets/models/g115.glb']);
}
if (only !== 'ext') {
  const s = own(anims(noModels(read(path.join(INT, 'interior.xml'))), (a) => /<type>\s*translate/.test(a))).replace('</PropertyList>', '<model><path>Panel/all-panels.xml</path></model>\n</PropertyList>');
  fs.writeFileSync(path.join(INT, '_interior.xml'), s, 'latin1');
  convert(['--entry', 'Models/Interior/_interior.xml', '--nested-scope', '--noatlas', '^(PanelLabels|interior|SwitchPanel)\\.png$', '--drop', String.raw`^([^|]*\|(HDR.*|(Seat|Rear)Cushion[LR]))$`, '--out', '_dbg/g115_pit_raw.glb']);
  // daylight of the cabin per vertex (sim/aircraft/cabinLight.js)
  execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), '_dbg/g115_pit_raw.glb', 'assets/models/g115_pit.glb', '--eye', '0.28,0.27,-1.13', '--eye', '-0.28,0.27,-1.13', '--eye', '0,0.25,-0.75', '--blockers', 'assets/models/g115.glb@0,0,0', '--low', '1', ...(process.argv.includes('--quick') ? ['--rays', '32', '--bounces', '3'] : [])], { cwd: ROOT, stdio: 'inherit' });
}
for (const [f, what] of [['g115', 'exterior'], ['g115_pit', 'cabin, instrument panel, seats and sticks']]) fs.writeFileSync(path.join(ROOT, `assets/models/${f}-LICENSE.txt`), `assets/models/${f}.glb
Grob G 115E Tutor ${what}, a modified version of the FlightGear "Grob-G115" (FGAddon,
https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Grob-G115/),
(c) 2008-2024 Emmanuel Baranger (helijah), Jon Stockill and the FlightGear contributors.
Licence: GNU General Public License v2 or later, https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Changes (December 2026, tools/gltf/pack_g115.mjs = the complete modification script): paint redrawn with the registration
G-BYVZ, new propeller blades, GPS screen contents left out, converted to glTF. Not an official Grob product.
`);
