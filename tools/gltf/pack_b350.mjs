// Beechcraft King Air 350 from the FlightGear "Beechcraft-King-Air" (Emmanuel Baranger, GPL-2.0)
//   -> assets/models/b350.glb (exterior) + LICENSE. The cabin this script made as well until December 2026 has been replaced:
//   assets/models/b350_pit.glb now comes from the KingAir-350 of C-FWES, tools/gltf/pack_b350pit.mjs
//
// The source is called "Super King Air"; its size (17.65 x 14.22 x 4.37 m), PT6A-60A engines and winglets are those of the
// King Air 350 (B300). What is changed here:
//  - outer wing scaled so that the span with winglets is 17.65 m, rear fuselage 78 mm longer (length 14.22 m)
//  - propeller blades scaled to the 105 in Hartzell (2.67 m), split into four, each with a feathering axis
//  - networked-play property names replaced, left main torque link repaired (its property did not exist)
//  - doubled panes, smoke, light billboards are left out
// The same point maps are applied to the FlightGear animation centres / axes.
// Source tree: _dbg/fgga/Beechcraft-King-Air. Usage: node tools/gltf/pack_b350.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { parseAC } from './fgac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRCREL = '_dbg/fgga/Beechcraft-King-Air', SRC = path.join(ROOT, SRCREL), MOD = path.join(SRC, 'Models');

// ------------------------------------------------------------------------------------ point maps (FG frame, m)
const WY = 5.3, KW = (8.825 - WY) / (9.061 - WY);
const wing = (p) => { const y = Math.abs(p[1]); return y <= WY || p[0] > 2 ? p : [p[0], Math.sign(p[1]) * (WY + (y - WY) * KW), p[2]]; };
const aft = (p) => [p[0] + 0.078 * Math.min(1, Math.max(0, (p[0] - 2.0) / 2.5)), p[1], p[2]];
const map = (p) => aft(wing(p));
const HUB = { G: [-5.518, -2.7746, -0.6418], D: [-5.518, 2.7746, -0.6418] }, KP = 1.3335 / 1.2305;

// ------------------------------------------------------------------------------------------------- AC3D helpers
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
const range = (V) => [0, 1, 2].map((k) => [Math.min(...V.map((p) => p[k])), Math.max(...V.map((p) => p[k]))]);

// ---------------------------------------------------------------------------------------------------------- XML
const read = (f) => fs.readFileSync(f, 'latin1').replace(/<!--[\s\S]*?-->/g, '');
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
const NET = { 0: 'b350/door', 6: 'gear/gear[0]/rollspeed-ms', 7: 'gear/gear[1]/rollspeed-ms', 8: 'gear/gear[2]/rollspeed-ms', 9: 'b350/steer-deg', 13: 'gear/gear[0]/compression-norm', 14: 'gear/gear[1]/compression-norm', 15: 'gear/gear[2]/compression-norm', 24: 'gear/gear[1]/compression-norm' };
const net = (a) => a.replace(/sim\/multiplay\/generic\/float\[(\d+)\]/g, (m, i) => NET[i] || m);
const LIC = 'GPL-2.0, Emmanuel Baranger (helijah) and FlightGear contributors: Beechcraft-King-Air, modified for T-Flight';
const convert = (args) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', SRCREL, '--acdir', 'Beechcraft-King-Air', '--license', LIC, ...args], { cwd: ROOT, stdio: 'inherit' });

// ------------------------------------------------------------------------------------------------------ paint
// The source's own skin is a Securite Civile B200. Default here = plain factory white, unregistered: window frames, de-icing
// boots, exhaust and light patches of the FlightGear sheets, everything else white. Two repaints that show real King Air 350s
// (Air Inuit C-GRJZ, Wheels Up N848UP) become liveries; the "PT6A-52" lettering (B200 engine) goes, the wing shading is softened.
async function paint() {
  const N = 2048, L = path.join(MOD, 'Liveries/2048x2048'), raw = (f) => sharp(f).removeAlpha().resize(N, N).raw().toBuffer(), sheet = {};
  for (const k of ['air-inuit', 'DCH', 'SC', 'Norlandair', 'IrishCG', 'WheelsUp']) sheet[k] = await raw(path.join(L, k + '.png'));
  const def = await raw(path.join(MOD, 'texture.png')), white = [def, ...Object.values(sheet)], med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  const frames = [[660, 235, 160, 70], [880, 250, 300, 65], [1325, 260, 75, 46], [660, 505, 75, 45], [876, 495, 300, 60], [1250, 485, 150, 70]]; // window frames
  const copy = (b, x, y, w, h, dy) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) b[((y + j) * N + x + i) * 3 + c] = b[((y + j + dy) * N + x + i) * 3 + c]; };
  const finish = (b) => {
    for (const [x, y] of [[56, 1462], [72, 1639], [1160, 1462], [1158, 1639]]) copy(b, x, y, 60, 18, 24); // engine type lettering
    for (let y = 728; y < 1380; y++) for (let x = 0; x < N; x++) { // painted-in flap shadows: the sun does that here
      const i = (y * N + x) * 3, hi = Math.max(b[i], b[i + 1], b[i + 2]), lo = Math.min(b[i], b[i + 1], b[i + 2]);
      if (hi - lo > 14 || lo > 228) continue;
      const t = Math.min(1, Math.max(0, (lo - 45) / 30)), k = t * t * (3 - 2 * t) * 0.65;
      for (let c = 0; c < 3; c++) b[i + c] += (228 - b[i + c]) * k;
    }
    return b;
  };
  const out = Buffer.from(def);
  for (let y = 0; y < 1380; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 3;
    if (y >= 728) { for (let c = 0; c < 3; c++) out[i + c] = med(white.map((b) => b[i + c])); continue; }
    if (x > 1725 && y > 395) { for (let c = 0; c < 3; c++) out[i + c] = sheet['air-inuit'][i + c]; continue; } // spinner metal
    const v = frames.some((r) => x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3]) ? sheet['air-inuit'][i] : 255;
    out[i] = out[i + 1] = out[i + 2] = v < 190 ? v : 229;
  }
  for (let y = 1366; y < 1780; y++) for (let x = 0; x < 1262; x++) for (let c = 0; c < 3; c++) out[(y * N + x) * 3 + c] = sheet['air-inuit'][(y * N + x) * 3 + c];
  copy(out, 1440, 1120, 230, 62, 64); // left-over registration under the right wing
  for (let y = 1395; y < 1786; y++) for (let x = 1262; x < 1862; x++) { const i = (y * N + x) * 3; if (Math.max(out[i], out[i + 1], out[i + 2]) - Math.min(out[i], out[i + 1], out[i + 2]) > 14) out[i] = out[i + 1] = out[i + 2] = 226; } // tailplane tips
  const img = (b) => sharp(b, { raw: { width: N, height: N, channels: 3 } });
  await img(finish(out)).png().toFile(path.join(MOD, 'b350_paint.png'));
  for (const [id, k] of [['airinuit', 'air-inuit'], ['wheelsup', 'WheelsUp']]) {
    const d = path.join(ROOT, 'assets/liveries/b350', id); fs.mkdirSync(d, { recursive: true });
    await img(finish(Buffer.from(sheet[k]))).jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toFile(path.join(d, 'b350_paint.jpg'));
  }
}

{
  await paint();
  const all = load(path.join(MOD, 'kingair.ac')), xml = read(path.join(MOD, 'kingair.xml')), extra = [];
  const ext = [...all.values()].filter((b) => !/^(HDRvitres|propblur[GD]|helice[GD])$/.test(b.name));
  for (const [S, i] of [['G', 0], ['D', 1]]) {
    const b = all.get('helice' + S), hub = HUB[S];
    // the four blades by the angle of each face about the hub
    const parts = [0, 1, 2, 3].map((k) => ({ ...b, name: `helice${S}${k + 1}`, S: [], V: [], ix: new Map() }));
    for (const s of b.S) {
      const c = s.refs.reduce((q, r) => [q[0] + b.V[r[0]][1] - hub[1], q[1] + b.V[r[0]][2] - hub[2]], [0, 0]);
      const q = parts[(Math.round((Math.atan2(c[1], c[0]) * 2) / Math.PI) + 4) % 4];
      q.S.push({ ...s, refs: s.refs.map((r) => { if (!q.ix.has(r[0])) { q.ix.set(r[0], q.V.length); const p = b.V[r[0]]; q.V.push([p[0], hub[1] + (p[1] - hub[1]) * KP, hub[2] + (p[2] - hub[2]) * KP]); } return [q.ix.get(r[0]), r[1], r[2]]; }) });
    }
    parts.forEach((q, k) => {
      const P = q.V.map((p) => p.map((v, j) => v - hub[j])), far = P.reduce((a, p) => (Math.hypot(p[1], p[2]) > Math.hypot(a[1], a[2]) ? p : a)), R = Math.hypot(far[1], far[2]);
      let d = [0, 0]; for (const p of P) { const r = Math.hypot(p[1], p[2]); if (r > 0.5) { d[0] += p[1] / r; d[1] += p[2] / r; } }
      const l = Math.hypot(...d); d = d.map((v) => v / l);
      const sec = P.filter((p) => { const r = p[1] * d[0] + p[2] * d[1]; return r > 0.5 * R && r < 0.9 * R; });
      let best = 0, ch = [1, 0];
      for (const p of sec) for (const u0 of sec) { const t = (v) => -v[1] * d[1] + v[2] * d[0], u = [p[0] - u0[0], t(p) - t(u0)], m = Math.hypot(...u); if (Math.abs((p[1] - u0[1]) * d[0] + (p[2] - u0[2]) * d[1]) < 0.1 && m > best) { best = m; ch = u; } }
      if (ch[1] < 0) ch = ch.map((v) => -v);
      const pitch = (Math.atan2(ch[0], ch[1]) * 180) / Math.PI, target = Math.sign(pitch) * 86;
      extra.push(rotAnim([q.name], `b350/feather${i}`, (-(target - pitch)).toFixed(2), hub, [0, d[0].toFixed(5), d[1].toFixed(5)]));
      if (!k) console.log(S, 'faces', parts.map((p) => p.S.length).join(), 'blade pitch', pitch.toFixed(1), 'chord', best.toFixed(3), 'radius', R.toFixed(3));
      ext.push(q);
    });
  }
  const has = new Set(ext.map((b) => b.name)), an = [], groups = new Map();
  for (const [g, S] of [['HeliceCompleteGauche', 'G'], ['HeliceCompleteDroite', 'D']]) groups.set(g, [`bol${S}`, `propdisc${S}`, 1, 2, 3, 4].map((v) => (typeof v === 'number' ? `helice${S}${v}` : v)));
  for (const a0 of blocks(xml, 'animation')) {
    const t = typeOf(a0), n = namesOf(a0), nm = a0.match(/<name>\s*(.*?)\s*<\/name>/)?.[1];
    if (!t && nm) { if (!/^HeliceComplete/.test(nm)) groups.set(nm, n.filter((q) => has.has(q))); continue; }
    if (!['rotate', 'translate', 'spin'].includes(t)) continue;
    const list = [...new Set(n.flatMap((q) => groups.get(q) || (has.has(q) ? [q] : [])))];
    if (!list.length) continue;
    let a = net(a0).replace(/<condition>[\s\S]*?<\/condition>/g, '');
    if (list[0] === 'axeD2' && list.length === 1) a = a.replace(/<factor>\s*-45\s*</, '<factor> 45 <');
    if (/steer-deg/.test(a)) a = a.replace(/<factor>\s*-0\.5\s*</, '<factor> -1 <');
    a = a.replace(/<object-name>[\s\S]*?<\/object-name>/g, '').replace(/<\/type>/, `</type>${names(list)}`);
    an.push(`<animation>${mapPoints(a, map)}</animation>`);
  }
  for (const b of ext) if (!/^helice/.test(b.name)) {
    const S = /^propdisc([GD])$/.exec(b.name)?.[1];
    b.V = b.V.map(S ? (p) => [p[0], HUB[S][1] + (p[1] - HUB[S][1]) * KP, HUB[S][2] + (p[2] - HUB[S][2]) * KP] : map);
  }
  for (const b of ext) if (!/^(vitres|propdisc|helice|roue|axe)/.test(b.name)) b.tex = 'b350_paint.png';
  save(path.join(MOD, '_b350.ac'), path.join(MOD, 'kingair.ac'), ext);
  fs.writeFileSync(path.join(MOD, '_b350.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>_b350.ac</path>\n${extra.join('\n')}\n${an.join('\n')}\n</PropertyList>\n`);
  const B = range(ext.filter((b) => !/^(prop|helice)/.test(b.name)).flatMap((b) => { const q = range(b.V); return [q.map((v) => v[0]), q.map((v) => v[1])]; }));
  console.log('length', (B[0][1] - B[0][0]).toFixed(3), 'span', (B[1][1] - B[1][0]).toFixed(3), 'z', B[2].map((v) => v.toFixed(3)).join(' .. '), 'x', B[0].map((v) => v.toFixed(3)).join(' .. '));
  convert(['--entry', 'Models/_b350.xml', '--fgtree', '--noatlas', '^(texture|b350_paint)', '--bigtex', '^(texture|b350_paint)', '--out', 'assets/models/b350.glb']);
}
for (const [f, what] of [['b350', 'exterior']]) fs.writeFileSync(path.join(ROOT, `assets/models/${f}-LICENSE.txt`), `assets/models/${f}.glb
Beechcraft King Air 350 ${what}, a modified version of the FlightGear "Beechcraft-King-Air"
(c) Emmanuel Baranger (helijah.free.fr) and the FlightGear contributors.
Licence: GNU General Public License v2, https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Changes (December 2026, tools/gltf/pack_b350.mjs = the complete modification script): dimensions corrected to the type
data, feathering propeller blades, repaired gear and gauge animations, converted to glTF.
Not an official Beechcraft / Textron product.
`);
