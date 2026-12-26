// Extra 300L (FlightGear EXTRA-EA300 2.2 alpha by Patrizio Melis, GPL-2.0) -> assets/models/ea300.glb (exterior) + LICENSE text.
// The cabin is packed by tools/gltf/pack_ea300pit.mjs.
// Changes: paint drawn new at 4096 px in the scheme of D-EXXT, a real Extra 300L (the source liveries are invented); propeller
// blades white in front and black behind; main legs, wheel pants and wheels split left / right so that the legs can flex; tail
// spring coil with fewer polygons; aerobatic sight on the left wing tip; own property names for canopy and legs; the source's
// pilot figure in the rear seat (hidden from inside: property ea300/crew).
// Source: _dbg/cand/ea300 (github.com/cobe571/EXTRA-EA300). Usage: node tools/gltf/pack_ea300.mjs [--paint] [--dump]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sharp = createRequire(path.join(ROOT, 'tools/gltf/x.js'))('sharp');
const SRC = path.join(ROOT, '_dbg/cand/ea300'), MOD = path.join(SRC, 'Models');
const LIC = 'GPL-2.0, Patrizio Melis: EXTRA-EA300 for FlightGear (github.com/cobe571/EXTRA-EA300), modified for T-Flight';

// ---- paint: texture islands are planar projections; every figure below is given in aircraft metres (x aft, y right, z up)
const S = 4096, P = (u, v) => `${(u * S).toFixed(1)} ${(v * S).toFixed(1)}`;
const MAP = {
  L: (x, z) => P(0.1326 * x + 0.3103, 0.1773 - 0.1326 * z), R: (x, z) => P(0.6896 - 0.1326 * x, 0.4448 - 0.1325 * z), // fuselage, canopy frame, fin, rudder
  T: (x, y) => P(0.0965 * y + 0.5004, 0.0965 * x + 0.6113), B: (x, y) => P(0.4996 - 0.0961 * y, 0.0961 * x + 0.8105), // wing top / bottom
};
const poly = (m, pts, fill) => `<path d="M${pts.map(([a, b]) => MAP[m](a, b)).join(' L')} Z" fill="${fill}"/>`;
const line = (m, pts, w = 2.4, c = 'rgba(48,52,58,.62)') => `<path d="M${pts.map(([a, b]) => MAP[m](a, b)).join(' L')}" fill="none" stroke="${c}" stroke-width="${w}"/>`;

// block capitals of the registration as outlines, height 1; [width, path]
const GLYPH = {
  D: [0.74, 'M0 0 H.36 C.62 0 .74 .19 .74 .5 C.74 .81 .62 1 .36 1 H0 Z M.2 .185 V.815 H.34 C.47 .815 .535 .7 .535 .5 C.535 .3 .47 .185 .34 .185 Z'],
  '-': [0.34, 'M0 .43 H.34 V.61 H0 Z'], E: [0.65, 'M0 0 H.63 V.185 H.2 V.395 H.58 V.575 H.2 V.815 H.65 V1 H0 Z'],
  X: [0.76, 'M0 0 H.235 L.385 .315 L.535 0 H.76 L.5 .49 L.77 1 H.535 L.38 .675 L.225 1 H-.01 L.255 .49 Z'], T: [0.66, 'M0 0 H.66 V.19 H.43 V1 H.23 V.19 H0 Z'],
};
function reg(text, x0, y0, w, h, turn = 0, edge = '#f1f2f3') { // px box
  let u = 0; const g = [...text].map((c) => { const [a, d] = GLYPH[c], s = `<path transform="translate(${u.toFixed(3)} 0)" d="${d}"/>`; u += a + 0.1; return s; }).join(''); u -= 0.1;
  const t = `translate(${x0} ${y0}) rotate(${turn}) scale(${w / u} ${h})`;
  return `<g transform="${t}" fill-rule="evenodd"><g fill="none" stroke="${edge}" stroke-width=".085" stroke-linejoin="round">${g}</g><g fill="#15284f">${g}</g></g>`;
}

const RED = '#ef3d1c', SILVER = '#b7babe', NAVY = '#17307c';
async function paint(file) {
  const side = (m) => {
    const band = [[-1.86, 0.06], [-0.9, 0.1], [0.1, 0.11], [1.08, 0.1], [1.95, 0.08], [1.87, -0.16], [1.14, -0.145], [0.11, -0.135], [-0.93, -0.125], [-1.86, -0.08]];
    const tail = [
      [[3.67, -0.055], [4.07, -0.02], [3.95, -0.3], [3.55, -0.33]], [[4.25, 0.0], [4.6, 0.03], [4.42, -0.24], [4.1, -0.27]], // lower rear fuselage
      [[4.2, 1.3], [4.59, 1.3], [4.51, 1.045], [4.18, 1.045]], [[4.38, 1.02], [4.63, 1.02], [4.55, 0.785], [4.29, 0.785]], [[4.48, 0.785], [4.78, 0.785], [4.68, 0.555], [4.39, 0.555]],
      [[4.58, 0.555], [4.88, 0.555], [4.78, 0.315], [4.48, 0.315]], [[4.69, 0.315], [4.98, 0.315], [4.87, 0.075], [4.59, 0.075]], [[4.8, 0.075], [5.09, 0.075], [4.95, -0.2], [4.68, -0.2]],
      [[4.92, 1.02], [5.02, 1.02], [5.02, 0.785], [4.8, 0.785]], [[4.99, 0.785 - 0.02], [5.1, 0.76], [5.1, 0.555], [4.9, 0.555]], [[5.04, 0.45], [5.14, 0.5], [5.14, 0.315], [4.99, 0.315]],
    ];
    const lines = [
      [[-0.92, 0.36], [-0.92, -0.6]], [[-0.92, -0.191], [1.875, -0.191]], [[0.236, -0.191], [0.236, -0.67]], [[1.55, -0.191], [1.55, -0.52]], [[3.15, 0.46], [3.15, -0.36]], // cowl, belly panels, tail cone
      [[2.51, 0.57], [2.51, 0.225], [3.15, 0.225]], [[2.265, 0.62], [2.265, 0.063], [1.92, 0.063]], [[4.63, 1.045], [4.63, -0.2]], [[4.255, 1.045], [4.63, 1.045]], // baggage hatch, turtle deck, rudder gap
      [[-1.2, 0.02], [-0.92, 0.02]], [[0.3, 0.31], [0.3, 0.05], [0.62, 0.05]],
    ];
    const cam = lines.map((l) => line(m, l)).join('') + [-1.05, -0.5, 0.1, 0.7, 1.3].map((x) => `<circle cx="${MAP[m](x, -0.2).split(' ')[0]}" cy="${MAP[m](x, -0.21).split(' ')[1]}" r="5" fill="rgba(60,64,70,.6)"/>`).join('');
    const [bx, by] = MAP[m](...(m === 'L' ? [1.985, 0.0] : [3.405, 0.035])).split(' ').map(Number); // left end of the word as seen on that side
    return poly(m, band, RED) + tail.map((t) => poly(m, t, RED)).join('') + cam + reg('D-EXXT', bx, by, 1.42 * 0.1326 * S, 0.3 * 0.1326 * S, m === 'L' ? -1.3 : 1.3);
  };
  // wing top: chequers of about 0.4 m, three rows (leading edge - spar, spar - hinge, aileron)
  const hinge = (y) => 0.865 - 0.1478 * (Math.abs(y) - 1.01), te = (y) => 1.2 - 0.166 * (Math.abs(y) - 1.0), le = (y) => -0.411 + 0.0725 * (Math.abs(y) - 1);
  let top = '';
  for (const s of [-1, 1]) { const Y = [0.62, 1.01, 1.41, 1.82, 2.25, 2.65, 3.04, 3.44, 3.82, 4.1], row = [(y) => le(y) - 0.12, (y) => le(y) + (hinge(y) - le(y)) * 0.47, hinge, (y) => te(y) + 0.06];
    for (let r = 0; r < 3; r++) for (let c = 0; c < Y.length - 1; c++) if ((c + r) % 2 === 0 && !(r === 2 && c === 0)) { const f = row[r], g = row[r + 1], a = Y[c], b = Y[c + 1]; top += poly('T', [[f(a), s * a], [f(b), s * b], [g(b), s * b], [g(a), s * a]], RED); }
    top += line('T', [[hinge(1.01), s * 1.01], [hinge(4), s * 4]], 4, 'rgba(30,32,36,.75)') + line('T', [[-0.5, s * 0.99], [1.3, s * 0.99]], 2.2) + line('B', [[hinge(1.01), s * 1.01], [hinge(4), s * 4]], 4, 'rgba(30,32,36,.75)') + line('B', [[-0.5, s * 0.99], [1.3, s * 0.99]], 2.2) + line('B', [[-0.5, s * 3.93], [0.7, s * 3.93]], 2); }
  const [ux, uy] = MAP.B(0.08, -1.32).split(' ').map(Number), under = reg('D-EXXT', ux, uy, 2.2 * 0.0961 * S, 0.46 * 0.0961 * S, 0);
  // wheel pants navy; the yellow maker's plate on the outer sides
  const pants = `<rect x="0" y="${0.6 * S}" width="${0.095 * S}" height="${0.28 * S}" fill="${NAVY}"/><rect x="${0.905 * S}" y="${0.6 * S}" width="${0.095 * S}" height="${0.28 * S}" fill="${NAVY}"/><rect x="${0.476 * S}" y="${0.63 * S}" width="${0.05 * S}" height="${0.225 * S}" fill="${NAVY}"/>`;
  const plate = (cx, cy, a) => `<g transform="translate(${cx} ${cy}) rotate(${a})"><rect x="-30" y="-22" width="60" height="44" rx="4" fill="#e9b91e"/><path d="M-20 -14 L-2 14 M-2 -14 L-20 14" stroke="#1b2450" stroke-width="7"/><path d="M8 -12 H24 M8 0 H22 M8 12 H24" stroke="#1b2450" stroke-width="5"/></g>`;
  const box = `<rect x="${0.482 * S}" y="${0.955 * S}" width="${0.018 * S}" height="${0.03 * S}" fill="#c0201a"/><rect x="${0.5 * S}" y="${0.955 * S}" width="${0.02 * S}" height="${0.03 * S}" fill="#1f9a3a"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}"><rect width="${S}" height="${S}" fill="${SILVER}"/>${side('L')}${side('R')}${top}${under}${pants}${plate(0.055 * S, 0.715 * S, -90)}${plate(0.948 * S, 0.715 * S, 90)}${box}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}

// ---- AC3D text helpers
const ac3 = ([x, y, z]) => [x, z, -y]; // FG metres -> file axes
const obj = (name, V, F, mat, { tex = null, crease = 40 } = {}) => `OBJECT poly\nname "${name}"\n${tex ? `texture "${tex}"\n` : ''}crease ${crease}\nnumvert ${V.length}\n${V.map((v) => ac3(v).map((q) => q.toFixed(5)).join(' ')).join('\n')}\nnumsurf ${F.length}\n${F.map((f) => `SURF 0x10\nmat ${mat}\nrefs ${f.length}\n${f.map((i) => `${i} 0 0`).join('\n')}`).join('\n')}\nkids 0\n`;
function tube(path3, r, n = 10) { // rod along a polyline
  const V = [], F = [], sub = (a, b) => a.map((v, i) => v - b[i]), nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let u = null; path3.forEach((p, i) => { const t = nrm(sub(path3[Math.min(i + 1, path3.length - 1)], path3[Math.max(i - 1, 0)])); u = nrm(cross(t, u ? cross(u, t) : Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])); if (!i && !u.every(Number.isFinite)) u = [0, 1, 0]; const w = cross(t, u), R = Array.isArray(r) ? r[i] : r; for (let k = 0; k < n; k++) { const a = (k / n) * 2 * Math.PI; V.push(p.map((q, j) => q + (u[j] * Math.cos(a) + w[j] * Math.sin(a)) * R)); } });
  for (let i = 0; i < path3.length - 1; i++) for (let k = 0; k < n; k++) { const j = (k + 1) % n; F.push([i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k]); }
  F.push(Array.from({ length: n }, (_, k) => n - 1 - k)); F.push(Array.from({ length: n }, (_, k) => (path3.length - 1) * n + k)); return [V, F];
}
const merge = (...m) => { const V = [], F = []; for (const [v, f] of m) { const b = V.length; V.push(...v); F.push(...f.map((q) => q.map((i) => i + b))); } return [V, F]; };

// seated pilot of the same source (Models/Interior/Pilot) as two objects, moved into the rear seat; base = number of its first material
const PILOT = fs.readFileSync(path.join(MOD, 'Interior/Pilot/FG-Acro-Pilot.ac'), 'latin1').replace(/\r/g, '');
function pilot(at, base) {
  const out = { Pilot: ['ea300pilot.jpg', [], []], 'Pilot-Visor': ['transp.png', [], []] };
  for (const b of PILOT.slice(PILOT.indexOf('OBJECT poly')).split(/(?=OBJECT poly\n)/)) {
    const [, V, S] = out[/Visor/.test(b.match(/name "(.*?)"/)[1]) ? 'Pilot-Visor' : 'Pilot'], loc = (b.match(/\nloc ([^\n]+)/)?.[1] || '0 0 0').trim().split(/\s+/).map(Number), nv = b.indexOf('numvert'), ns = b.indexOf('numsurf'), o = V.length;
    for (const l of b.slice(nv, ns).trim().split('\n').slice(1)) V.push(l.trim().split(/\s+/).map((v, i) => (+v + loc[i] + at[i]).toFixed(5)).join(' '));
    for (const q of b.slice(ns).split(/(?=SURF )/).slice(1)) { const [h, r] = q.replace(/kids 0[\s\S]*$/, '').split(/(?<=refs \d+\n)/); S.push(h.replace(/mat (\d+)/, (_, m) => `mat ${base + +m}`) + r.trim().split('\n').map((l) => l.replace(/^\s*\d+/, (i) => o + +i)).join('\n') + '\n'); }
  }
  return Object.entries(out).map(([n, [tex, V, S]]) => `OBJECT poly\nname "${n}"\ntexture "${tex}"\ncrease 60\nnumvert ${V.length}\n${V.join('\n')}\nnumsurf ${S.length}\n${S.join('')}kids 0\n`);
}

function model() {
  let ac = fs.readFileSync(path.join(MOD, 'EXTRA-EA300.ac'), 'latin1').replace(/\r/g, '');
  const nMat = (ac.match(/^MATERIAL/gm) || []).length, first = ac.indexOf('OBJECT world');
  const mats = ['MATERIAL "Blade-White" rgb 0.7600 0.7650 0.7600  amb 1 1 1  emis 0 0 0  spec 0.5 0.5 0.5  shi 60 trans 0.0000', 'MATERIAL "Sight-Carbon" rgb 0.0300 0.0310 0.0330  amb 1 1 1  emis 0 0 0  spec 0.4 0.4 0.4  shi 50 trans 0.0000', 'MATERIAL "Spring-Steel" rgb 0.4200 0.4300 0.4400  amb 1 1 1  emis 0 0 0  spec 0.8 0.8 0.8  shi 70 trans 0.0000'];
  const head = ac.slice(0, first) + mats.concat(PILOT.match(/^MATERIAL.*$/gm)).join('\n') + '\n'; let body = ac.slice(first);
  const at = body.indexOf('OBJECT poly'), world = body.slice(0, at).replace(/kids \d+\n/, ''), blocks = body.slice(at).split(/(?=OBJECT poly\n)/); const out = [];
  for (let b of blocks) {
    const name = b.match(/name "(.*?)"/)[1]; b = b.replace(/texture "texture\.jpg"/, 'texture "ea300paint.png"').replace(/texture "propeller\.jpg"/, 'texture "ea300prop.png"');
    if (name === 'Shk-Abs.014' || /^(PropBlur0|PropDisk0)$/.test(name)) continue;
    const nv = b.indexOf('numvert'), ns = b.indexOf('numsurf'), loc = (b.match(/\nloc ([^\n]+)/)?.[1] || '0 0 0').trim().split(/\s+/).map(Number);
    const V = b.slice(nv, ns).trim().split('\n').slice(1).map((l) => l.trim().split(/\s+/).map(Number)), surfs = b.slice(ns).split(/(?=SURF )/).slice(1).map((s) => s.replace(/kids 0[\s\S]*$/, '')), idx = (s) => s.split(/refs \d+\n/)[1].trim().split('\n').map((l) => +l.trim().split(/\s+/)[0]);
    const pre = b.slice(0, nv).replace(/\ndata \d+\n[^\n]*/, ''), vt = b.slice(nv, ns), put = (n, list, fix = (s) => s) => list.length && out.push(pre.replace(/name ".*?"/, `name "${n}"`) + vt + `numsurf ${list.length}\n${list.map(fix).join('')}kids 0\n`);
    if (/^(Gear-F\.00[01]|Wheel-Cover\.00[01])$/.test(name)) { const c = (s) => idx(s).reduce((t, i) => t + V[i][2] + loc[2], 0); put(name + '-L', surfs.filter((s) => c(s) > 0)); put(name + '-R', surfs.filter((s) => c(s) <= 0)); continue; } // file z = -right
    if (name === 'Prop0.000') { // faces looking forward: white; the pilot's side stays black
      const nx = (s) => { const q = idx(s).map((i) => V[i]); let n = 0; for (let k = 0; k < q.length; k++) { const a = q[k], c = q[(k + 1) % q.length]; n += (a[1] - c[1]) * (a[2] + c[2]); } return n; }; const f = surfs.filter((s) => nx(s) < 0), k = surfs.filter((s) => nx(s) >= 0);
      put(name, k); put('Prop0.002', f, (s) => s.replace(/mat \d+/, `mat ${nMat}`)); out[out.length - 1] = out[out.length - 1].replace(/texture ".*?"\n/, ''); continue;
    }
    out.push(b.replace(/\ndata \d+\n[^\n]*/, ''));
  }
  // tail wheel spring: 11 turns
  const A = [4.722, 0, -0.306], B = [4.934, 0, -0.407], ax = B.map((v, i) => v - A[i]), L = Math.hypot(...ax), t = ax.map((v) => v / L), n1 = [0, 1, 0], n2 = [-t[2], 0, t[0]], coil = [];
  for (let i = 0; i <= 11 * 14; i++) { const k = i / (11 * 14), a = k * 11 * 2 * Math.PI; coil.push([0, 1, 2].map((j) => A[j] + ax[j] * k + 0.0092 * (n1[j] * Math.cos(a) + n2[j] * Math.sin(a)))); }
  out.push(obj('Tail-Spring', ...tube(coil, 0.0016, 6), nMat + 2, { crease: 80 }));
  // sight: carbon tube along the left wing tip, on it the triangular frame that shows 45 deg and vertical lines against the horizon
  const y = -4.035, z = -0.18, X = [0.62, 1.02], h = 0.3, rod = (a, b) => tube([a, b], 0.0042, 8), fr = [];
  for (const s of [1, -1]) fr.push(rod([X[0], y, z], [(X[0] + X[1]) / 2, y, z + s * h]), rod([X[1], y, z], [(X[0] + X[1]) / 2, y, z + s * h]));
  fr.push(rod([(X[0] + X[1]) / 2, y, z - h], [(X[0] + X[1]) / 2, y, z + h]), rod([(X[0] + X[1]) / 2, y, z + h * 0.98], [(X[0] + X[1]) / 2, y + 0.16, z]), rod([(X[0] + X[1]) / 2, y + 0.16, z], [(X[0] + X[1]) / 2, y, z - h * 0.98]));
  out.push(obj('Sight', ...merge(tube([[-0.12, y, z], [-0.1, y, z], [1.24, y, z], [1.25, y, z]], [0.006, 0.0125, 0.0125, 0.006], 14), ...fr), nMat + 1, { crease: 50 }));
  out.push(...pilot([0.358, -0.128, 0], nMat + mats.length));
  fs.writeFileSync(path.join(MOD, '_EA300.ac'), head + world + `kids ${out.length}\n` + out.join(''), 'latin1');
  return out.length;
}

const grp = (name, list) => `<animation><name>${name}</name>${list.map((n) => `<object-name>${n}</object-name>`).join('')}</animation>`;
const pt = (t, p) => `<${t}><x-m>${p[0]}</x-m><y-m>${p[1]}</y-m><z-m>${p[2]}</z-m></${t}>`, dir = (a) => `<axis><x>${a[0]}</x><y>${a[1]}</y><z>${a[2]}</z></axis>`, ends = (a, b) => `<axis><x1-m>${a[0]}</x1-m><y1-m>${a[1]}</y1-m><z1-m>${a[2]}</z1-m><x2-m>${b[0]}</x2-m><y2-m>${b[1]}</y2-m><z2-m>${b[2]}</z2-m></axis>`;
const turn = (type, list, prop, factor, rest) => `<animation><type>${type}</type>${list.map((n) => `<object-name>${n}</object-name>`).join('')}<property>${prop}</property><factor>${factor}</factor>${rest}</animation>`;
function xml() {
  const s = 'surface-positions/', leg = (d) => [`Gear-F.000-${d}`, `Gear-F.001-${d}`, `Wheel-Cover.000-${d}`, `Wheel-Cover.001-${d}`, `Wheel-${d}.000`, `Wheel-${d}.001`];
  fs.writeFileSync(path.join(MOD, '_EA300.xml'), `<?xml version="1.0"?>\n<PropertyList>\n<path>_EA300.ac</path>\n${[
    grp('PropellerFULL', ['Prop0.000', 'Prop0.001', 'Prop0.002', 'Spinner.000', 'Spinner.001', 'Spinner.002', 'Spinner.003', 'Spinner.004']),
    grp('Rear-Wheel', ['Gear-R.002', 'Gear-R.003', 'Wheel-B.000', 'Wheel-B.001', 'Wheel-B.002', 'Wheel-B.003', 'Wheel-B.004']),
    grp('All-Canopy-OUT', ['Canopy.000-OUT', 'Canopy-Glass.OUT.000', 'Canopy-Glass.OUT.001', 'Canopy-Glass.OUT.002']), grp('Leg-L', leg('L')), grp('Leg-R', leg('R')),
    turn('spin', ['PropellerFULL'], '/engines/engine[0]/rpm', 1, pt('center', [-1.92043, 0, 0]) + dir([-1, 0, 0])),
    turn('rotate', ['Aleiron-L.000', 'Aleiron-L.001', 'Aleiron-L.002'], s + 'left-aileron-pos-norm', -30, ends([0.86537, -1.01147, -0.18089], [0.42402, -3.99736, -0.18103])),
    turn('rotate', ['Aleiron-R.000', 'Aleiron-R.001', 'Aleiron-R.002'], s + 'right-aileron-pos-norm', -30, ends([0.42402, 3.99736, -0.18089], [0.86537, 1.01147, -0.18103])),
    turn('rotate', ['Elevator-L.000', 'Elevator-L.001'], s + 'elevator-pos-norm', 25, ends([4.34793, -1.59722, 0.17655], [4.33743, -0.05126, 0.18317])),
    turn('rotate', ['Elevator-R.000', 'Elevator-R.001', 'Elevator-R.002', 'Elevator-R.003'], s + 'elevator-pos-norm', 25, ends([4.33743, 0.05126, 0.18317], [4.34793, 1.59722, 0.17655])),
    turn('rotate', ['Rudder.000', 'Rudder.001', 'Rudder.002', 'Rudder.003', 'Rudder.004', 'Rudder-Base-Light', 'Rudder-Base-Light-Mirror', 'Rudder-Tie-L', 'Rudder-Tie-R', 'Rudder-Top-Glass-Red', 'Top-Light-Red'], s + 'rudder-pos-norm', 30, pt('center', [4.71385, 0, 0.51267]) + dir([0, 0, 1])),
    turn('spin', ['Wheel-L.000', 'Wheel-L.001'], '/gear/gear[0]/rollspeed-ms', 30, pt('center', [-0.34049, -0.89021, -1.25719]) + dir([0, -1, 0])),
    turn('spin', ['Wheel-R.000', 'Wheel-R.001'], '/gear/gear[1]/rollspeed-ms', 30, pt('center', [-0.34049, 0.89021, -1.25719]) + dir([0, -1, 0])),
    turn('spin', ['Wheel-B.000', 'Wheel-B.001', 'Wheel-B.002', 'Wheel-B.003', 'Wheel-B.004'], '/gear/gear[2]/rollspeed-ms', 30, pt('center', [5.09035, 0, -0.46119]) + dir([0, -1, 0])),
    turn('rotate', ['Rear-Wheel'], 'ea300/steer', 1, pt('center', [4.98847, 0, -0.37898]) + dir([0, 0, 1])),
    turn('rotate', ['Leg-L'], 'ea300/legL', 1, pt('center', [-0.2, -0.4, -0.6]) + dir([1, 0, 0])), turn('rotate', ['Leg-R'], 'ea300/legR', 1, pt('center', [-0.2, 0.4, -0.6]) + dir([1, 0, 0])),
    '<animation><type>select</type><object-name>Pilot</object-name><object-name>Pilot-Visor</object-name><condition><property>ea300/crew</property></condition></animation>',
    turn('rotate', ['All-Canopy-OUT'], 'ea300/canopy', -85, ends([0.45368, 0.41286, 0.26878], [1.58322, 0.36345, 0.20313])),
  ].join('\n')}\n</PropertyList>\n`);
}

await paint(path.join(MOD, 'ea300paint.png'));
if (process.argv.includes('--paint')) process.exit(0);
{ // propeller sheet without the yellow tip ring of the source
  const { data: d, info: q } = await sharp(path.join(MOD, 'propeller.jpg')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < d.length; i += 3) if (d[i] > 90 && d[i + 1] > 70 && d[i + 2] < d[i] * 0.55) { d[i] = 21; d[i + 1] = 21; d[i + 2] = 23; }
  await sharp(d, { raw: { width: q.width, height: q.height, channels: 3 } }).png().toFile(path.join(MOD, 'ea300prop.png'));
}
await sharp(path.join(MOD, 'Interior/Pilot/FG-Pilot.jpg')).resize(1024, 1024).jpeg({ quality: 88 }).toFile(path.join(MOD, 'ea300pilot.jpg'));
const n = model(); xml(); console.log('objects', n);
execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/cand/ea300', '--acdir', 'EXTRA-EA300', '--entry', 'Models/_EA300.xml', '--fgtree', '--noatlas', '^ea300(paint|pilot)', '--bigtex', '^ea300paint', '--separate', String.raw`\|(Canopy-Glass\.OUT\.000|Fuselage-Glass\.000|Fuselage\.000)$`, '--out', 'assets/models/ea300.glb', '--license', LIC, ...process.argv.filter((a) => a === '--dump')], { cwd: ROOT, stdio: 'inherit' });
fs.writeFileSync(path.join(ROOT, 'assets/models/ea300-LICENSE.txt'), `Extra 300L: ea300.glb, ea300_pit.glb and the pictures and reduced models made from them
(assets/ui/cards, load, show, fly: ea300.*)

Source: EXTRA-EA300 2.2 alpha for FlightGear, (c) 2017-2019 Patrizio Melis
https://github.com/cobe571/EXTRA-EA300
Licence: GNU General Public License version 2 (LICENSE file and file headers of the source; its README names version 3 or later).
https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

Changed for T-Flight (2026-12): converted to glTF. Exterior: paint drawn new after photographs of D-EXXT, a real Extra 300L;
propeller colours; main legs split left / right; lighter tail spring; sight frame added. Cabin: tube frame, side walls, stick and
supports kept; instrument panels, seats, belts, pedals, levers and placards built new after the figures of the Extra 300L
Pilot's Operating Handbook and Illustrated Parts Catalogue; daylight baked into the vertices.
The changed files are under the same licence; the scripts that made them are tools/gltf/pack_ea300.mjs and pack_ea300pit.mjs.
`);
