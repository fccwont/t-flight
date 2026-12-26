// Beechcraft Baron 58 from the FlightGear "B58-Baron" (Adrian Fernandez Gomez, GPL-2.0)
//   -> assets/models/b58.glb (exterior) + assets/models/b58_pit.glb (cabin, panel, instruments) + LICENSE files
//
// What is changed here (sizes from the type data: span 11.53 m, length 9.09 m, height 2.97 m, tailplane 4.85 m):
//  - wing outboard of the nacelles, rear fuselage, tailplane and fin stretched / shortened by a few per cent
//  - the propeller blades get a feathering axis, the cowl flaps, trim wheels and cowl-flap levers an animation
//  - light billboards, landing-light cones, empty objects and doubled panes are left out
// The same point maps are applied to the FlightGear animation centres / axes.
// Source tree: _dbg/fgb58. Usage: node tools/gltf/pack_b58.mjs [--ext|--pit]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { parseAC } from './fgac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, '_dbg/fgb58'), MOD = path.join(SRC, 'Models');
const only = process.argv.includes('--ext') ? 'ext' : process.argv.includes('--pit') ? 'pit' : '';

// ------------------------------------------------------------------------------------ point maps (FG frame, m)
const WY = 2.6, KW = (5.765 - WY) / (5.596 - WY);
const WING = (p) => { const y = Math.abs(p[1]); return y <= WY ? p : [p[0], Math.sign(p[1]) * (WY + (y - WY) * KW), p[2]]; };
const aft = (x) => x + 0.06 * Math.min(1, Math.max(0, (x - 5.9) / 1.4));
const BODY = (p) => [aft(p[0]), p[1], p[2]];
const TAIL = (p) => { // tailplane + fin share one object
  let [x, y, z] = p;
  if (z < 0.5 && Math.abs(y) > 0.2) y = Math.sign(y) * (0.2 + (Math.abs(y) - 0.2) * (2.425 - 0.2) / (2.135 - 0.2));
  if (z > 0.75) z = 0.75 + (z - 0.75) * 0.873;
  return [aft(x), y, z];
};
const mapOf = (n) => (/^(Mesh\.08[04]|elevator|rudder|Mesh\.007|Mesh\.08[67])$/.test(n) ? TAIL : /^(Mesh\.003|Mesh|Mesh\.002|LeftAileron|RightAileron|LFlap|RFlap|left_light_cover|right_light_cover)$/.test(n) ? (p) => BODY(WING(p)) : BODY);

// ------------------------------------------------------------------------------------------------- AC3D helpers
// objects in the FG frame: { name, tex, crease, V: [[x, y, z]], S: [{ flags, mat, refs: [[vi, u, v]] }] }
function load(file) {
  const ac = parseAC(file), out = new Map();
  const walk = (o, l) => {
    const L = o.loc.map((v, i) => v + l[i]);
    if (o.verts.length && o.surfs.length) {
      out.set(o.name, { name: o.name, tex: o.texture, crease: o.crease, V: o.verts.map((v) => [v[0] + L[0], -(v[2] + L[2]), v[1] + L[1]]),
        S: o.surfs.map((s) => ({ flags: s.flags, mat: s.mat, refs: s.refs.map((r) => [r[0], r[1] * o.texrep[0] + o.texoff[0], r[2] * o.texrep[1] + o.texoff[1]]) })) });
    }
    o.kids.forEach((k) => walk(k, L));
  };
  ac.roots.forEach((r) => walk(r, [0, 0, 0]));
  return out;
}
function save(file, src, list) {
  const head = fs.readFileSync(src, 'latin1').split(/\r?\n/).filter((l) => /^(AC3D|MATERIAL)/.test(l));
  const o = [...head, 'OBJECT world', `kids ${list.length}`], n = (v) => +v.toFixed(6);
  for (const b of list) {
    o.push('OBJECT poly', `name "${b.name}"`);
    if (b.tex) o.push(`texture "${b.tex}"`);
    o.push(`crease ${b.crease}`, `numvert ${b.V.length}`);
    for (const p of b.V) o.push(`${n(p[0])} ${n(p[2])} ${n(-p[1])}`);
    o.push(`numsurf ${b.S.length}`);
    for (const s of b.S) { o.push(`SURF 0x${s.flags.toString(16)}`, `mat ${s.mat}`, `refs ${s.refs.length}`); for (const r of s.refs) o.push(`${r[0]} ${n(r[1])} ${n(r[2])}`); }
    o.push('kids 0');
  }
  fs.writeFileSync(file, o.join('\n') + '\n');
}
const bbox = (V) => [0, 1, 2].map((k) => [Math.min(...V.map((p) => p[k])), Math.max(...V.map((p) => p[k]))]);

// ---------------------------------------------------------------------------------------------------------- XML
const xmlBlocks = (file) => fs.readFileSync(file, 'latin1').replace(/<!--[\s\S]*?-->/g, '').replace(/--0\.0046/g, '-0.0046');
const blocks = (src, tag) => [...src.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const namesOf = (a) => [...a.matchAll(/<object-name>\s*(.*?)\s*<\/object-name>/g)].map((q) => q[1]);
const typeOf = (a) => (a.match(/<type>\s*(\S+?)\s*<\/type>/) || [, ''])[1];
function mapPoints(a, f) {
  for (const [tx, ty, tz] of [['x-m', 'y-m', 'z-m'], ['x1-m', 'y1-m', 'z1-m'], ['x2-m', 'y2-m', 'z2-m']]) {
    const q = [tx, ty, tz].map((t) => a.match(new RegExp(`<${t}>\\s*(-?[\\d.]+)\\s*</${t}>`)));
    if (q.some((m) => !m)) continue;
    const r = f(q.map((v) => +v[1]));
    [tx, ty, tz].forEach((t, i) => { a = a.replace(q[i][0], `<${t}>${r[i].toFixed(5)}</${t}>`); });
  }
  return a;
}
const names = (n) => n.map((s) => `<object-name>${s}</object-name>`).join('');
const rotAnim = (n, prop, factor, c, ax, off = 0) => `<animation><type>rotate</type>${names(n)}<property>${prop}</property><factor>${factor}</factor><offset-deg>${off}</offset-deg><center><x-m>${c[0]}</x-m><y-m>${c[1]}</y-m><z-m>${c[2]}</z-m></center><axis><x>${ax[0]}</x><y>${ax[1]}</y><z>${ax[2]}</z></axis></animation>`;
const LIC = 'GPL-2.0, Adrian Fernandez Gomez and FlightGear contributors: B58-Baron, modified for T-Flight';
const convert = (args) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fgb58', '--acdir', 'B58-Baron', '--license', LIC, ...args, ...process.argv.slice(2).filter((a) => a === '--dump')], { cwd: ROOT, stdio: 'inherit' });

// ------------------------------------------------------------------------------------------------------ geometry
const all = load(path.join(MOD, 'b58baron.ac')), xml = xmlBlocks(path.join(MOD, 'b58baron.xml'));
const JUNK = /^(BeaconLight|NavLight|StrobeL|StrobeR|LandingLight|[LR]_cone_fast|[LR]_prop_fast_I|glass_int)/;
const INNER = /^(Mesh\.(004|018|019|06[3-9]|07[0-4]|078|079|094|095|102|104|113|148|149|150|152|154|155)|mesh_9999|fuel_vent|[LR]_(mixture|prop|throttle)\d$|(Left|Right)_pedal|Panel|prop_sync|round_annunciator|stall_warning|YokeL_mount)/;
const ext = [], inn = [];
for (const b of all.values()) if (!JUNK.test(b.name)) (INNER.test(b.name) ? inn : ext).push(b);
const obj = (n) => all.get(n);

if (only !== 'pit') {
  const extra = [];
  // propeller: feathering about each blade's span axis; angle from the blade's own pitch at 70 % radius to 84 degrees
  for (const [S, hub] of [['L', [1.263, -1.631, 0.14]], ['R', [1.263, 1.632, 0.14]]]) for (const k of [1, 2, 3]) {
    const b = obj(`${S}_Prop${k}_slow`), P = b.V.map((p) => p.map((v, i) => v - hub[i])), far = P.reduce((a, p) => (Math.hypot(p[1], p[2]) > Math.hypot(a[1], a[2]) ? p : a));
    let d = [0, 0]; for (const p of P) { const r = Math.hypot(p[1], p[2]); if (r > 0.5) { d[0] += p[1] / r; d[1] += p[2] / r; } }
    const l = Math.hypot(...d); d = d.map((v) => v / l);
    const R = Math.hypot(far[1], far[2]);
    const sec = P.filter((p) => { const r = p[1] * d[0] + p[2] * d[1]; return r > 0.55 * R && r < 0.85 * R; });
    // chord: longest distance inside the section, in (x, tangential) coordinates; tangential t = d rotated +90 deg about x
    let best = 0, ch = [1, 0];
    for (const p of sec) for (const q of sec) { const t = (v) => -v[1] * d[1] + v[2] * d[0], u = [p[0] - q[0], t(p) - t(q)], m = Math.hypot(...u); if (m > best) { best = m; ch = u; } }
    if (ch[1] < 0) ch = ch.map((v) => -v);
    const pitch = Math.atan2(ch[0], ch[1]) * 180 / Math.PI, target = Math.sign(pitch) * 84;
    // right-hand rotation about the span axis (0, d) turns t towards -x (x cross ... sign checked in the viewer)
    extra.push(rotAnim([b.name], `b58/feather${S === 'L' ? 0 : 1}`, (-(target - pitch)).toFixed(2), hub, [0, d[0].toFixed(5), d[1].toFixed(5)]));
    if (k === 1) console.log(S, 'blade pitch at 0.7 R', pitch.toFixed(1), 'radius', R.toFixed(3));
  }
  // cowl flaps: hinged at the forward edge
  for (const [n, i] of [['Mesh.061', 0], ['Mesh.060', 1]]) { const B = bbox(obj(n).V); extra.push(rotAnim([n], `b58/cowl${i}`, -24, [B[0][0].toFixed(4), 0, B[2][0].toFixed(4)], [0, -1, 0])); console.log(n, JSON.stringify(B.map((q) => q.map((v) => +v.toFixed(3))))); }

  const has = new Set(ext.map((b) => b.name)), an = [], groups = new Map();
  for (const a0 of blocks(xml, 'animation')) {
    const t = typeOf(a0), n = namesOf(a0), group = !t && /<name>/.test(a0);
    if (group) { const m = n.filter((q) => has.has(q)); groups.set(a0.match(/<name>\s*(.*?)\s*<\/name>/)[1], m); continue; } // (groups written out below)
    if (!['rotate', 'translate', 'spin'].includes(t)) continue;
    let list = n.flatMap((q) => groups.get(q) || (has.has(q) ? [q] : []));
    if (!list.length) continue;
    let a = a0;
    if (/gear\[0\]|rudder-pos/.test(a) && /nose_gear_group/.test(a) && /rudder-pos/.test(a)) { // steering: fork and wheel only
      a = a.replace(/surface-positions\/rudder-pos-norm/, 'b58/steer-norm'); list = ['nose_wheel1', 'nose_wheel2', 'nose_wheel_strut1', 'nose_wheel_strut2', 'nose_wheel_strut3'];
    }
    a = a.replace(/<object-name>[\s\S]*?<\/object-name>/g, '').replace(/<\/type>/, `</type>${names([...new Set(list)])}`);
    an.push(`<animation>${mapPoints(a, mapOf(list[0]))}</animation>`);
  }
  for (const b of ext) { const f = mapOf(b.name); b.V = b.V.map(f); if (/^[LR]_Prop\d_slow$/.test(b.name)) { const y0 = b.name[0] === 'L' ? -1.631 : 1.632; b.V = b.V.map((p) => [p[0], y0 + (p[1] - y0) * 1.015, 0.14 + (p[2] - 0.14) * 1.015]); } }
  // paint: the 1024 px sheets are enlarged (smooth edges close up) with a light unsharp mask; same artwork
  for (const [s, d, k] of [['Baron_58_paint.png', 'b58_paint.png', 4096], ['deriva.png', 'b58_tail.png', 2048]]) await sharp(path.join(MOD, s)).resize(k, k, { kernel: 'lanczos3', fit: 'fill' }).sharpen({ sigma: 2.2, m1: 0.6, m2: 1.2 }).png({ compressionLevel: 6 }).toFile(path.join(MOD, d));
  for (const b of ext) b.tex = { 'Baron_58_paint.png': 'b58_paint.png', 'deriva.png': 'b58_tail.png' }[b.tex] || b.tex;
  save(path.join(MOD, '_b58.ac'), path.join(MOD, 'b58baron.ac'), ext);
  fs.writeFileSync(path.join(MOD, '_b58.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>_b58.ac</path>\n${an.join('\n')}\n${extra.join('\n')}\n</PropertyList>\n`);
  const B = bbox(ext.filter((b) => !/prop_fast/.test(b.name)).flatMap((b) => bbox(b.V)[0].map((x, i) => [x, bbox(b.V)[1][i], bbox(b.V)[2][i]])));
  console.log('length', (B[0][1] - B[0][0]).toFixed(3), 'span', (B[1][1] - B[1][0]).toFixed(3), 'z', B[2].map((v) => v.toFixed(3)).join(' .. '));
  convert(['--entry', 'Models/_b58.xml', '--fgtree', '--noatlas', '^(b58_|prop)', '--bigtex', '^b58_', '--out', 'assets/models/b58.glb']);
}
if (only !== 'ext') {
  const has = new Set(inn.map((b) => b.name)), an = [];
  for (const a of blocks(xml, 'animation')) if (['rotate', 'translate'].includes(typeOf(a)) && namesOf(a).some((n) => has.has(n))) an.push(`<animation>${a}</animation>`);
  // trim wheels (pitch at the pedestal's left side, aileron on its face, rudder), cowl flap levers
  const c = (n) => bbox(obj(n).V).map((q) => ((q[0] + q[1]) / 2).toFixed(4));
  an.push(rotAnim(['Mesh.113'], 'b58/trim-pitch', 540, c('Mesh.113'), [0, 1, 0]), rotAnim(['Mesh.150'], 'b58/trim-roll', 180, c('Mesh.150'), [0, 0, 1]),
    rotAnim(['Mesh.104', 'Mesh.152'], 'b58/trim-yaw', 180, c('Mesh.104'), [-1, 0, 0]));
  for (const [n, i] of [['Mesh.149', 0], ['Mesh.148', 1]]) an.push(rotAnim([n], `b58/cowl-lever[${i}]`, 36, [2.90, 0, -0.144], [0, 1, 0], -18));
  save(path.join(MOD, '_b58pit.ac'), path.join(MOD, 'b58baron.ac'), inn);
  const models = blocks(xml, 'model').filter((m) => !/Effects\/(lights|shadow)|kap140/i.test(m)).map((m) => `<model>${m}</model>`);
  fs.writeFileSync(path.join(MOD, '_b58pit.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>_b58pit.ac</path>\n${an.join('\n')}\n${models.join('\n')}\n</PropertyList>\n`);
  convert(['--entry', 'Models/_b58pit.xml', '--nested-scope', '--noatlas', '^(interior|object4|object8|B58baron-1)\\.png$', '--bigtex', '^(interior|object4|object8|B58baron-1)', '--drop', '^[^|]*\\|(ecran|popup|menu)', '--out', 'assets/models/b58_pit.glb']);
}
for (const [f, what] of [['b58', 'exterior'], ['b58_pit', 'cabin, instrument panel and instruments']]) fs.writeFileSync(path.join(ROOT, `assets/models/${f}-LICENSE.txt`), `assets/models/${f}.glb
Beechcraft Baron 58 ${what}, a modified version of the FlightGear "B58-Baron"
(c) Adrian Fernandez Gomez and the FlightGear contributors (instruments partly from the FlightGear c172p / FGData).
Licence: GNU General Public License v2, https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Changes (December 2026, tools/gltf/pack_b58.mjs = the complete modification script): dimensions corrected to the type
data, feathering propeller blades, cowl flap and trim wheel animation, enlarged paint sheets, converted to glTF.
Not an official Beechcraft / Textron product.
`);
