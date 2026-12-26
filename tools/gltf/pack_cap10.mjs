// Mudry / Apex CAP 10 C (FlightGear, Flavien Blanc, Clement de l'Hamaide, Christian Thiriot "PATTEN" and the PAF team, GPL-2.0-or-later, FGAddon)
// -> assets/models/cap10.glb (exterior) + cap10_pit.glb (cabin, panel, instruments, seats, sticks, pedals) + LICENSE files.
// Changes: sliding canopy cut loose from the windscreen (own property cap10/canopy) with its own edge frames; round windscreen hoop
// and the arch behind it resampled smooth, satin black; carpet and hoop cloth repainted; seat shells subdivided, back cushions, five-point harnesses and engraved label plates
// added; directional gyro (DA40, Bea Wolf) and turn-and-bank gauge (dhc6, M. Kraus, J. Schellhase), both GPL-2.0-or-later, in the two
// holes the source leaves blank although their switches are there; every circuit breaker its own object; the GPS / COM / clock / accelerometer displays left out (drawn by cap10Screens.js);
// daylight of the cabin baked per vertex (tools/gltf/cabinlight.mjs, attribute _LIT, read by sim/aircraft/cabinLight.js). Paint: the source's F-GYIT (a real CAP 10 C, c/n 312).
// Source: _dbg/fgga/Cap10C. Usage: node tools/gltf/pack_cap10.mjs [--ext|--pit] [--nolight] [--lightonly: bake the last converted cabin again] [--rays n] [--keepraw: reuse the converted cabin] [--tex: repaint again]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { ROOT, io, loadThree, triangles, BVH, cast, packNormals, smoothNormals, splitMaterial, subdivide, remesh, evenLight } from './pack_cap10_lib.mjs';
import { parseAC } from './fgac.mjs';

const sharp = createRequire(path.join(ROOT, 'tools/gltf/x.js'))('sharp');
const SRC = path.join(ROOT, '_dbg/fgga/Cap10C'), MOD = path.join(SRC, 'Models'), INT = path.join(MOD, 'Interior'), PAN = path.join(INT, 'Panel'), OUT = path.join(ROOT, 'assets/models');
const has = (f) => process.argv.includes(f), only = has('--ext') ? 'ext' : has('--pit') ? 'pit' : '';
const LIC = 'GPL-2.0-or-later, Flavien Blanc, Clement de l\'Hamaide, Christian Thiriot (PATTEN), PAF team: FlightGear Cap10C (FGAddon), modified for T-Flight';
const convert = (args) => execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/ac2glb.mjs'), '--src', '_dbg/fgga/Cap10C', '--acdir', 'Cap10C', ...args, '--license', LIC], { cwd: ROOT, stdio: 'inherit' });
const read = (f) => fs.readFileSync(f, 'latin1').replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '');
const strip = (s) => s.replace(/<nasal>[\s\S]*?<\/nasal>/g, '').replace(/<sound>[\s\S]*?<\/sound>/g, '').replace(/<effect>[\s\S]*?<\/effect>/g, '');
const noModels = (s) => strip(s).replace(/<model>[\s\S]*?<\/model>/g, '');
const anims = (s, keep) => s.replace(/<animation>[\s\S]*?<\/animation>/g, (a) => (keep(a) ? a : ''));
const names = (l) => l.map((n) => `<object-name>${n}</object-name>`).join('');
const slide = (l) => `<animation><type>translate</type>${names(l)}<property>cap10/canopy</property><factor>0.78</factor><axis><x>1</x><y>0</y><z>0</z></axis></animation>`;
const END = '</PropertyList>';
// writes an AC3D file again after edit(object) (returns a list of objects that replaces it)
const reAC = (file, out, edit) => {
  const src = fs.readFileSync(file, 'latin1'), head = src.replace(/\r/g, '').split('\n').filter((l) => /^(AC3D|MATERIAL)/.test(l)), ac = parseAC(file), f = (x) => +x.toFixed(6);
  const w = (o) => [`OBJECT ${o.type}`, ...(o.name ? [`name "${o.name}"`] : []), ...(o.texture ? [`texture "${o.texture}"`] : []), ...(o.texrep && (o.texrep[0] !== 1 || o.texrep[1] !== 1) ? [`texrep ${o.texrep.join(' ')}`] : []), ...(o.texoff && (o.texoff[0] || o.texoff[1]) ? [`texoff ${o.texoff.join(' ')}`] : []), ...(o.crease != null && o.type === 'poly' ? [`crease ${o.crease}`] : []), ...(o.rot ? [`rot ${o.rot.join(' ')}`] : []), ...(o.loc.some((x) => x) ? [`loc ${o.loc.join(' ')}`] : []),
    ...(o.verts.length ? [`numvert ${o.verts.length}`, ...o.verts.map((v) => v.map(f).join(' '))] : []), ...(o.surfs.length ? [`numsurf ${o.surfs.length}`, ...o.surfs.flatMap((s) => [`SURF 0x${s.flags.toString(16)}`, `mat ${s.mat}`, `refs ${s.refs.length}`, ...s.refs.map((r) => `${r[0]} ${f(r[1])} ${f(r[2])}`)])] : []), `kids ${o.kids.length}`, ...o.kids.flatMap(w)];
  const go = (o) => { o.kids = o.kids.flatMap((k) => (go(k), edit(k) || [k])); }; ac.roots.forEach(go);
  fs.writeFileSync(out, [...head, ...ac.roots.flatMap(w)].join('\n') + '\n', 'latin1');
};
const part = (o, name, surfs) => { const map = new Map(), verts = [], s = surfs.map((q) => ({ ...q, refs: q.refs.map((r) => { if (!map.has(r[0])) { map.set(r[0], verts.length); verts.push(o.verts[r[0]]); } return [map.get(r[0]), r[1], r[2]]; }) })); return { ...o, name, verts, surfs: s, kids: [] }; };
// connected parts of an object (welded by position)
const pieces = (o) => { const par = o.verts.map((_, i) => i), key = new Map(), find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }; o.verts.forEach((v, i) => { const k = v.map((x) => x.toFixed(4)).join(); if (key.has(k)) par[find(i)] = find(key.get(k)); else key.set(k, i); }); for (const s of o.surfs) for (const r of s.refs) par[find(r[0])] = find(s.refs[0][0]); const C = new Map(); for (const s of o.surfs) { const r = find(s.refs[0][0]); (C.get(r) || C.set(r, []).get(r)).push(s); } return [...C.values()]; };

// ------------------------------------------------------------------------------------------------------- exterior
if (only !== 'pit' && !has('--lightonly')) {
  // the source's one support-canopy object: 7 glareshield deck, 8 sills, 11 windscreen hoop stay; 9 rollers and 10 centre strip slide
  reAC(path.join(MOD, 'cap10c.ac'), path.join(MOD, '_cap10c.ac'), (o) => (o.name === 'support-canopy' && o.surfs.length ? [part(o, 'canopyfix', o.surfs.filter((s) => ![9, 10, 11].includes(s.mat))), part(o, 'hoopstay', o.surfs.filter((s) => s.mat === 11)), part(o, 'canopyslide', o.surfs.filter((s) => [9, 10].includes(s.mat)))] : null));
  const s = anims(noModels(read(path.join(MOD, 'cap10c.xml'))), (a) => /<type>\s*(rotate|translate|spin)/.test(a) && !/helice-ge-tourn/.test(a)).replace('cap10c.ac', '_cap10c.ac')
    .replace(/sim\/multiplay\/generic\/int\[9\]/g, 'cap10/rpm').replace(/<condition>[\s\S]*?<\/condition>/g, '').replace(END, slide(['canopyslide', 'vitre'])
      // tail wheel: castors with the rudder, its fork gives way with the leaf spring
      + `<animation><type>rotate</type>${names(['FourcheRoulette', 'roueA'])}<property>cap10/steer</property><factor>1</factor><center><x-m>3.848</x-m><y-m>0</y-m><z-m>-0.25</z-m></center><axis><x>0</x><y>0</y><z>1</z></axis></animation><animation><type>translate</type>${names(['FourcheRoulette', 'RessortGouverne', 'roueA'])}<property>cap10/oleoT</property><factor>1</factor><axis><x>0</x><y>0</y><z>1</z></axis></animation>` + END);
  fs.writeFileSync(path.join(MOD, '_cap10c.xml'), s, 'latin1');
  convert(['--entry', 'Models/_cap10c.xml', '--fgtree', '--noatlas', '^texture\\.png$', '--bigtex', '^texture\\.png$', '--separate', String.raw`\|(vitre|verriere|fuselage_1|hoopstay)$`, '--drop', '\\|(helice-ge-tourn|fuselage_0.*)$', '--out', 'assets/models/cap10.glb']);
  const doc = await io.read(path.join(OUT, 'cap10.glb')); console.log('smooth glass', smoothNormals(doc, (n) => /\|(vitre|verriere)$/.test(n.getName())), 'triangles'); packNormals(doc); await io.write(path.join(OUT, 'cap10.glb'), doc);
}

// ---------------------------------------------------------------------------------------------------------- cabin
if (has('--lightonly')) await light(); else if (only !== 'ext') await pit();

async function pit() {
  // ---- textures: satin black hoop, fine dark carpet behind the seats (the source's photo reads as gravel at this scale)
  if (!fs.existsSync(path.join(INT, 'cap10int.png')) || has('--tex')) {
  const { data: d, info } = await sharp(path.join(INT, 'interior.png')).removeAlpha().raw().toBuffer({ resolveWithObject: true }), W = info.width;
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const area = (x0, y0, x1, y1, fn) => { for (let y = Math.round(y0 * W); y < y1 * W; y++) for (let x = Math.round(x0 * W); x < x1 * W; x++) { const i = (y * W + x) * 3, c = fn(x, y, d[i], d[i + 1], d[i + 2]); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; } };
  area(0.322, 0.008, 0.65, 0.044, () => { const k = 24 + rnd() * 3; return [k, k + 0.5, k + 1.5]; });
  const low = Array.from({ length: 40 * 40 }, rnd), lo = (x, y) => { const u = x / 60, v = y / 60, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (p, q) => low[(q % 40) * 40 + (p % 40)]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
  area(0, 0.678, 0.5285, 1, (x, y) => { const k = 47 + 9 * lo(x, y) + (rnd() - 0.5) * 22 * rnd(); return [k, k + 1, k + 4]; });
  await sharp(d, { raw: { width: W, height: info.height, channels: 3 } }).png().toFile(path.join(INT, 'cap10int.png'));
  }

  // ---- panel: every breaker an object of its own (cb1..cb24, left to right, top row first)
  const cbs = []; let n = 0;
  reAC(path.join(PAN, 'panel.ac'), path.join(PAN, '_panel.ac'), (o) => {
    if (o.name !== 'fusibles' || !o.surfs.length) return null;
    const P = pieces(o).map((q) => { const v = q.flatMap((s) => s.refs.map((r) => o.verts[r[0]])), m = (k) => (Math.min(...v.map((p) => p[k])) + Math.max(...v.map((p) => p[k]))) / 2; return { q, x: -(m(2) + o.loc[2]), y: m(1) + o.loc[1] }; }).sort((a, b) => (a.x < 0 ? 9 : 0) - (b.x < 0 ? 9 : 0) || Math.round((b.y - a.y) * 100) || a.x - b.x);
    return P.map(({ q, x, y }) => { cbs.push({ x, y }); return part(o, `cb${++n}`, q); });
  });
  // ---- the two blank holes: directional gyro and turn-and-bank gauge, each in the gyro's bezel
  const INS = path.join(PAN, 'Instruments'), DGS = path.join(ROOT, '_dbg/cand/da40/Models/Interior/Panel/Instruments/dg'), TBS = path.join(ROOT, '_dbg/fgga/dhc6/Models/Flightdeck/Instruments/tc');
  for (const [d, files] of [['DG', [[DGS, 'dg.png']]], ['TB', [[TBS, 'tc.png']]]]) { fs.mkdirSync(path.join(INS, d), { recursive: true }); for (const [src, q] of files) fs.copyFileSync(path.join(src, q), path.join(INS, d, d === 'TB' ? 'tb.png' : q)); }
  const rot = (o, prop, extra = '') => `<animation><type>rotate</type><object-name>${o}</object-name><property>${prop}</property><factor>1</factor>${extra}<axis><x>-1</x><y>0</y><z>0</z></axis></animation>`, xml = (d, file, ac, body = '') => fs.writeFileSync(path.join(INS, d, file), `<?xml version="1.0"?>\n<PropertyList><path>${ac}</path>${body}</PropertyList>\n`, 'latin1');
  reAC(path.join(DGS, 'dg.ac'), path.join(INS, 'DG/dg.ac'), () => null); reAC(path.join(DGS, 'dg.ac'), path.join(INS, 'DG/case.ac'), (o) => (o.surfs.length && !/case|glass/.test(o.name) ? [] : null));
  reAC(path.join(TBS, 'tc.ac'), path.join(INS, 'TB/tb.ac'), (o) => { if (!o.surfs.length) return null; if (!/^(TCface|TCneedle|Ref|Ball)$/.test(o.name)) return []; o.texture = 'tb.png'; o.name = 'tb.' + o.name; o.loc = o.loc.map((v) => v * 0.8); o.verts = o.verts.map((v) => v.map((q) => q * 0.8)); return null; });
  const knobC = (y) => `<center><x-m>0</x-m><y-m>${y}</y-m><z-m>-0.032252</z-m></center>`;
  xml('DG', 'dg.xml', 'dg.ac', rot('dg.face', 'cap10/dg/card') + rot('dg.bug.hdg', 'cap10/dg/bug') + rot('dg.knob.hdg', 'cap10/dg/knobHdg', knobC(0.031892)) + rot('dg.knob.offset', 'cap10/dg/knobSet', knobC(-0.031892))); xml('DG', 'case.xml', 'case.ac');
  xml('TB', 'tb.xml', 'tb.ac', rot('tb.TCneedle', 'cap10/tb/needle') + rot('tb.Ball', 'cap10/tb/ball', '<center><x-m>0</x-m><y-m>0</y-m><z-m>0.24</z-m></center>'));
  const inst = (file, x, y, z) => `<model><path>Aircraft/Cap10C/Models/Interior/Panel/Instruments/${file}</path><offsets><x-m>${x}</x-m><y-m>${y}</y-m><z-m>${z}</z-m></offsets></model>`, blanks = inst('DG/dg.xml', -0.2925, -0.2212, 0.1508) + inst('DG/case.xml', -0.2925, -0.3148, 0.1508) + inst('TB/tb.xml', -0.293, -0.3148, 0.1508);
  const cbAnim = cbs.map((_, i) => `<animation><type>translate</type><object-name>cb${i + 1}</object-name><property>cap10/cb/${i + 1}</property><factor>0.0042</factor><axis><x>1</x><y>0</y><z>0</z></axis></animation>`).join('\n');
  fs.writeFileSync(path.join(PAN, '_panel.xml'), read(path.join(PAN, 'panel.xml')).replace('panel.ac', '_panel.ac').replace(/<object-name>fusibles<\/object-name>/g, '').replace(/<model>(?:(?!<\/model>)[\s\S])*?Bille\/bille\.xml[\s\S]*?<\/model>/, '').replace(END, blanks + cbAnim + '\n' + END), 'latin1');

  // corner points of the arch behind the windscreen in FuselageInt, centre to right: outer aft, inner aft, middle, inner front, outer front
  const ARCH = [[420, 415, 414, 400, 399, 395, 397, 407, 406], [640, 643, 647, 650, 653, 655, 658, 661, 664], [642, 645, 648, 651, 654, 657, 659, 662, 665], [641, 644, 646, 649, 652, 656, 660, 663, 668], [409, 402, 403, 405, 408, 416, 394, 393, 401]];
  // ---- cabin: canopy parts slide, hoop out (own part below)
  reAC(path.join(INT, 'interior.ac'), path.join(INT, '_interior.ac'), (o) => {
    if (o.texture === 'interior.png') o.texture = 'cap10int.png';
    // the arch behind the windscreen (eight straight pieces a side) is built again as a smooth one below
    if (o.name === 'FuselageInt') { const n0 = o.surfs.length, pt = ARCH.flat().map((i) => o.verts[i]), on = o.verts.map((v) => pt.some((q) => Math.abs(q[0] - v[0]) < 0.012 && Math.abs(q[1] - v[1]) < 0.012 && Math.abs(Math.abs(q[2]) - Math.abs(v[2])) < 0.012)); o.surfs = o.surfs.filter((s) => !s.refs.every((r) => on[r[0]])); if (n0 - o.surfs.length !== 64) throw Error('arch pieces ' + (n0 - o.surfs.length)); }
    // the cover between the seats: three sharp-edged boxes, built again with rounded edges below
    if (o.name === 'partie_centrale') { if (o.surfs.length !== 125) throw Error('centre cover changed'); o.surfs = o.surfs.filter((_, i) => i > 13 && i < 69 || i > 96); }
    return null;
  });
  const s = anims(strip(read(path.join(INT, 'interior.xml'))).replace(/<model>(?:(?!<\/model>)[\s\S])*?Pilot[\s\S]*?<\/model>/g, ''), (a) => /<type>\s*(rotate|translate|pick)/.test(a)).replace('interior.ac', '_interior.ac').replace(/Panel\/panel\.xml/g, 'Panel/_panel.xml')
    .replace(END, `<effect><inherits-from>glass</inherits-from>${names(['VitreInt', 'VerriereInt'])}</effect>${slide(['VitreInt', 'joint_verriere', 'poignee-ext', 'poignee-int', 'aerateur'])}${END}`);
  if (!s.includes('_panel.xml')) throw Error('panel path'); fs.writeFileSync(path.join(INT, '_interior.xml'), s, 'latin1');
  const RAW = path.join(ROOT, '_dbg/cap10w/pit1.glb'), raw = path.relative(ROOT, RAW).replace(/\\/g, '/');
  if (!has('--keepraw') || !fs.existsSync(RAW)) convert(['--entry', 'Models/Interior/_interior.xml', '--nested-scope', '--noatlas', '^(panel|cap10int|plaque|plaque-info-basD|seats|palonnier|handle|aerator)\\.png$',
    '--separate', String.raw`\|(aiguille1|aiguille3|poussoir|molette-(petite|grosse|onoff)|gma340\.Knob\..*|On-Off-Vol|Chanel-Button|(clear|club|enter|flgt|moins|plus)_[01]|sieges|screen|face-on|Display-Off|warning\.00[234])$|^chrono\|face$`,
    '--drop', String.raw`\|(backlight|structure_0|click-[LR]|gma340\.pick\..*|(TX|PG|Chanel)-Digit|(Stby|Use)-Digit.*|Display-On|Adjust(CCW|CW))$`, '--out', raw]);

  const doc = await io.read(RAW), root = doc.getRoot(), buf = root.listBuffers()[0], T = await loadThree(), { THREE } = T;
  // one picture, several surfaces: names a light / surface pass can tell apart
  const inside = (u, v, a, b, c, e) => u > a && u < c && v > b && v < e;
  console.log('surfaces', JSON.stringify(splitMaterial(doc, 'cap10int', (u, v) => (inside(u, v, 0, 0.678, 0.5285, 1) ? 'sidewall' : inside(u, v, 0.5, 0.315, 0.98, 0.547) || inside(u, v, 0.628, 0.545, 0.705, 0.768) || inside(u, v, 0.716, 0.82, 0.985, 0.995) ? 'carpet' : inside(u, v, 0.525, 0.818, 0.712, 1) ? 'rubbermat' : 'cabinmetal'))));
  const animated = root.listNodes().find((q) => q.getName() === 'animated'), scene = root.listScenes()[0];
  const matN = (re) => root.listMaterials().find((m) => re.test(m.getName()));
  const mat = (name, c, rough, metal = 0) => doc.createMaterial(name).setBaseColorFactor([...c, 1]).setRoughnessFactor(rough).setMetallicFactor(metal);
  const M = { cloth: mat('own_cloth', [1, 1, 1], 0.95), frame: mat('own_frame', [0.009, 0.0092, 0.01], 0.4), rim: mat('own_rim', [0.034, 0.034, 0.035], 0.55), steel: mat('own_steel', [0.42, 0.43, 0.44], 0.34, 0.9), label: mat('own_label', [1, 1, 1], 0.55), seats: matN(/^seats/) };
  // adds a three.js geometry; tint = linear colour in COLOR_0; fg = animation records (then a node of its own)
  const BLACK = [0.011, 0.0115, 0.0125];
  const acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buf), bag = new Map();
  const add = (m, g, { tint = null, inst = 'own', obj = '', fg = null } = {}) => {
    if (g.index === null) g = T.mergeVertices(g, 1e-5); const c = g.attributes.position.count; if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c * 2), 2));
    const q = tint || [1, 1, 1]; g.setAttribute('color', new THREE.Float32BufferAttribute(Float32Array.from({ length: c * 3 }, (_, i) => q[i % 3]), 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (fg) return put(m, g, `${inst}|${obj}`, { inst, obj, fg }); (bag.get(m) || bag.set(m, []).get(m)).push(g);
  };
  const put = (m, g, name, extras) => { const p = doc.createPrimitive().setMaterial(m).setAttribute('POSITION', acc('VEC3', new Float32Array(g.attributes.position.array))).setAttribute('NORMAL', acc('VEC3', new Float32Array(g.attributes.normal.array))).setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(g.attributes.uv.array))).setAttribute('COLOR_0', acc('VEC3', new Float32Array(g.attributes.color.array))).setIndices(acc('SCALAR', new Uint32Array(g.index.array))); const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)); if (extras) { node.setExtras(extras); animated.addChild(node); } else scene.addChild(node); };

  // ---- hoop and canopy edges: smooth sweeps through the source's own points
  const curve = (pts) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const mirrored = (half) => [...half.map(([x, y, z]) => [-x, y, z]).reverse(), ...half]; // half: from the centre outwards, x > 0
  // section in the plane of (outward normal, across): list of [outward, across]; "centre" is what outward points away from
  const sweep = (pts, sec, centre, steps, smooth = true) => {
    const c = curve(pts), P = [], U = [], J = [], k = sec.length, t = new THREE.Vector3(), o = new THREE.Vector3(), a = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) { const p = c.getPointAt(i / steps); c.getTangentAt(i / steps, t); o.set(p.x - centre[0], p.y - centre[1], centre[2] == null ? 0 : p.z - centre[2]); o.addScaledVector(t, -o.dot(t)).normalize(); a.crossVectors(t, o).normalize(); for (const [u, v] of sec) { P.push(p.x + o.x * u + a.x * v, p.y + o.y * u + a.y * v, p.z + o.z * u + a.z * v); U.push(0, 0); } }
    if (!smooth) { const Q = [], I = []; for (let j = 0; j < k; j++) { const o = Q.length / 3; for (let i = 0; i <= steps; i++) for (const q of [j, (j + 1) % k]) { const e = (i * k + q) * 3; Q.push(P[e], P[e + 1], P[e + 2]); } for (let i = 0; i < steps; i++) { const a = o + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(Q, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((Q.length / 3) * 2), 2)); g.setIndex(I); if (volume(g) < 0) { for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]]; g.setIndex(I); } g.computeVertexNormals(); return g; }
    for (let i = 0; i < steps; i++) for (let j = 0; j < k; j++) { const A = i * k + j, B = i * k + ((j + 1) % k); J.push(A, A + k, B, B, A + k, B + k); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(J);
    if (volume(g) < 0) { for (let i = 0; i < J.length; i += 3) [J[i], J[i + 1]] = [J[i + 1], J[i]]; g.setIndex(J); }
    g.computeVertexNormals(); return g;
  };
  // band between two curves that run side by side, turned towards the point "to"
  const ribbon = (a, b, steps, to) => {
    const P = [], J = []; for (let i = 0; i <= steps; i++) for (const c of [a, b]) { const p = c.getPoint(i / steps); P.push(p.x, p.y, p.z); }
    for (let i = 0; i < steps; i++) { const k = i * 2; J.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2)); g.setIndex(J); g.computeVertexNormals();
    const n = g.attributes.normal, c = steps; if (n.getX(c) * (to[0] - P[c * 3]) + n.getY(c) * (to[1] - P[c * 3 + 1]) + n.getZ(c) * (to[2] - P[c * 3 + 2]) < 0) { for (let i = 0; i < J.length; i += 3) [J[i], J[i + 1]] = [J[i + 1], J[i]]; g.setIndex(J); g.computeVertexNormals(); }
    return g;
  };
  const volume = (g) => { const p = g.attributes.position, x = g.index; let v = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); for (let i = 0; i < x.count; i += 3) { a.fromBufferAttribute(p, x.getX(i)); b.fromBufferAttribute(p, x.getX(i + 1)); c.fromBufferAttribute(p, x.getX(i + 2)); v += a.dot(b.cross(c)); } return v; };
  const ring = (r, m = 16) => Array.from({ length: m }, (_, i) => [r * Math.cos((i / m) * 2 * Math.PI), r * Math.sin((i / m) * 2 * Math.PI)]), flat = (h, w, r = 0.001) => [[-h / 2, -w / 2 + r], [-h / 2, w / 2 - r], [-h / 2 + r, w / 2], [h / 2 - r, w / 2], [h / 2, w / 2 - r], [h / 2, -w / 2 + r], [h / 2 - r, -w / 2], [-h / 2 + r, -w / 2]];
  { const I = parseAC(path.join(INT, 'interior.ac')); let hoop = null, glass = null, hull = null; const find = (o, L) => { const l = o.loc.map((v, i) => v + L[i]), P = () => o.verts.map((v) => [-(v[2] + l[2]), v[1] + l[1], v[0] + l[0]]); if (o.name === 'structure_0') hoop = P(); if (o.name === 'VitreInt') glass = P(); if (o.name === 'FuselageInt') hull = P(); o.kids.forEach((k) => find(k, l)); }; I.roots.forEach((r) => find(r, [0, 0, 0]));
    const C = []; for (let i = 0; i + 11 < hoop.length; i += 12) C.push([0, 1, 2].map((k) => hoop.slice(i, i + 12).reduce((a, p) => a + p[k], 0) / 12)); C.sort((a, b) => Math.atan2(a[1] - 0.05, a[0]) - Math.atan2(b[1] - 0.05, b[0]));
    const H = C.filter((p, i) => !i || Math.hypot(...p.map((x, k) => x - C[i - 1][k])) > 0.004); add(M.frame, sweep(H, ring(0.0096), [0, 0.05], 96));
    // arch behind the windscreen, through the source's corner points
    const rows = ARCH.map((l) => { const p = l.map((i) => hull[i]); p[0] = [0, p[0][1], p[0][2]]; if (p.some((q, i) => i && !(q[0] > p[i - 1][0]))) throw Error('arch points'); return curve([...p.slice(1).map(([x, y, z]) => [-x, y, z]).reverse(), ...p]); });
    for (const [i, j, m, tint, z] of [[0, 1, M.rim, null, 1], [1, 2, M.cloth, BLACK, -0.19], [2, 3, M.cloth, BLACK, -0.19], [3, 4, M.rim, null, -1.4]]) add(m, ribbon(rows[i], rows[j], 112, [0, 0.4, z]), { tint });
    // edges of the sliding canopy: front ring, rear ring, side rails
    const rim = (z0, z1) => glass.filter((p) => p[0] > 0 && p[2] > z0 && p[2] < z1), F = rim(-0.2, -0.1).sort((a, b) => a[0] - b[0]), R = glass.filter((p) => p[0] > 0 && [[0.03, 1.197], [0.098, 1.194], [0.192, 1.182], [0.28, 1.157], [0.36, 1.121], [0.428, 1.073], [0.482, 1.025], [0.52, 0.954], [0.525, 0.914]].some((q) => Math.abs(q[0] - p[0]) < 0.002 && Math.abs(q[1] - p[2]) < 0.002)).sort((a, b) => a[0] - b[0]);
    const uniq = (l) => l.filter((p, i) => l.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-3) === i), f1 = uniq(F), r1 = uniq(R).sort((a, b) => b[1] - a[1]); if (f1.length < 8 || r1.length < 7) throw Error('canopy rim ' + f1.length + ' ' + r1.length);
    const fg = [{ t: 'translate', p: 'cap10/canopy', f: 0.78, c: [0, 0, 0], a: [0, 0, 1], objs: ['rim'] }], bits = [sweep(mirrored(f1), flat(0.005, 0.03), [0, 0.05], 80, false), sweep(mirrored(r1), flat(0.005, 0.034), [0, 0.0], 72, false)];
    for (const k of [-1, 1]) { const side = uniq(glass.filter((p) => p[0] * k > 0.4 && p[1] < 0.112)).sort((a, b) => a[2] - b[2]); bits.push(sweep(side.map(([x, , z]) => [x - k * 0.001, 0.113, z]), flat(0.005, 0.03), [0, 0.113], 40, false)); }
    for (const g of bits) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    add(M.rim, T.mergeGeometries(bits), { inst: 'own', obj: 'rim', fg }); }

  // ---- seats: back cushions on the plain shells, webbing laid over them
  const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, hex = (h) => [lin((h >> 16) & 255), lin((h >> 8) & 255), lin(h & 255)];
  console.log('seat shells rounded', subdivide(doc, (q) => /seats\|sieges/.test(q.getName()), 2), 'triangles');
  const seat = new BVH(triangles(doc, (q) => /seats\|sieges/.test(q.getName()))), cush = [];
  const backZ = (x, y) => { const [t, h] = cast(seat, x, y, 0.2, 0, 0, 1, 0.6); return h < 0 ? null : 0.2 + t; };
  for (const X of [-0.27, 0.27]) {
    const NX = 44, NY = 56, P = [], U = [], J = [], hw = 0.192, y0 = -0.196, y1 = 0.142, e = (u, p, q) => Math.max(0, 1 - Math.abs(u) ** p) ** (1 / q);
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
      const u = Math.sin(((i / NX) * 2 - 1) * 1.5708), v = Math.sin(((j / NY) * 2 - 1) * 1.5708), top = v > 0.2 ? 1 - 0.1 * ((v - 0.2) / 0.8) ** 3 : 1, x = X + u * hw * top, y = (y0 + y1) / 2 + (v * (y1 - y0)) / 2, zs = backZ(X + Math.max(-0.186, Math.min(0.186, u * hw * top)), Math.min(y, 0.13)) ?? 0.45;
      const au = Math.abs(u), bol = 1 / (1 + Math.exp(-(au - 0.72) * 26)), seam = (d, w) => Math.exp(-((d / w) ** 2)); let t = 0.034 + 0.02 * bol + 0.007 * (1 - (u / 0.72) ** 2) * (1 - bol); t -= 0.009 * seam(au - 0.7, 0.022); if (au < 0.72) t -= 0.0065 * (seam(v + 0.34, 0.03) + seam(v - 0.3, 0.03)); // side bolsters, two cross seams
      P.push(x, y, zs + 0.002 - (t + 0.002) * e(u, 7, 2.4) * e(v, 9, 2.4)); U.push(0.455 + 0.255 * (u + 1), 0.775 - 0.155 * (v + 1));
    }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1; J.push(a, c, b, b, c, c + 1); }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(J); g.computeVertexNormals(); if (g.attributes.normal.getZ(Math.floor(NY / 2) * (NX + 1) + Math.floor(NX / 2)) > 0) { for (let i = 0; i < J.length; i += 3) [J[i], J[i + 1]] = [J[i + 1], J[i]]; g.setIndex(J); g.computeVertexNormals(); }
    cush.push(g); add(M.seats, g.clone());
  }
  const soft = new BVH(new Float32Array([...triangles(doc, (q) => /seats\|sieges/.test(q.getName())), ...cush.flatMap((g) => { const q = g.toNonIndexed().attributes.position.array; return Array.from(q); })]));
  const front = (x, y) => { const [t, h] = cast(soft, x, y, 0.05, 0, 0, 1, 0.6); return h < 0 ? null : 0.05 + t; }, up = (x, z) => { const [t, h] = cast(soft, x, 0.02, z, 0, -1, 0, 0.6); return h < 0 ? null : 0.02 - t; };
  // webbing: points with their outward normals
  const strap = (pts, w, th = 0.0024) => {
    const c = curve(pts.map((p) => p[0])), N = 72, nn = pts.map((p) => new THREE.Vector3(...p[1]).normalize()), P = [], J = [], O = new THREE.Vector3(), t = new THREE.Vector3(), B = new THREE.Vector3(), U = [];
    const V = []; for (let i = 0; i <= N; i++) { const s = i / N, p = c.getPoint(s), f = s * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(f)); c.getTangent(s, t); O.lerpVectors(nn[k], nn[k + 1], f - k); B.crossVectors(t, O).normalize(); O.crossVectors(B, t).normalize(); for (const [a, b] of [[-1, 0], [-1, 1], [1, 1], [1, 0]]) V.push([p.x + (B.x * a * w) / 2 + O.x * b * th, p.y + (B.y * a * w) / 2 + O.y * b * th, p.z + (B.z * a * w) / 2 + O.z * b * th]); }
    for (let k = 0; k < 4; k++) { const o = P.length / 3; for (let i = 0; i <= N; i++) for (const q of [k, (k + 1) % 4]) { P.push(...V[i * 4 + q]); U.push(0, 0); } for (let i = 0; i < N; i++) { const a = o + i * 2; J.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(J); if (volume(g) < 0) { for (let i = 0; i < J.length; i += 3) [J[i], J[i + 1]] = [J[i + 1], J[i]]; g.setIndex(J); } g.computeVertexNormals(); return g;
  };
  const at = (g, pos, rot = [0, 0, 0]) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
  const box = (w, h, dd, r) => new T.RoundedBoxGeometry(w, h, dd, 3, r), cyl = (r, h, r2 = r) => new THREE.CylinderGeometry(r, r2, h, 36), WEB = hex(0x2a3a5c), BLK = hex(0x1b1c1e);
  const deck = new BVH(triangles(doc, (q, m) => /^sidewall/.test(m.getName()))), dk = 0.3 - cast(deck, 0.3, 0.3, 0.72, 0, -1, 0, 0.8)[0]; // rear deck
  // cover between the seats (the source's boxes, edges rounded; its plain grey from the cabin picture)
  for (const [w, y1, z0, z1, r] of [[0.064, -0.159, -0.143, 0.562, 0.013], [0.136, -0.229, -0.141, 0.562, 0.011], [0.064, -0.229, -0.273, -0.13, 0.01]]) { const g = box(w, y1 + 0.36, z1 - z0, r), uv = g.attributes.uv; at(g, [0, (y1 - 0.36) / 2, (z0 + z1) / 2]); for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.04 + 0.13 * uv.getX(i), 0.322 + 0.034 * uv.getY(i)); add(matN(/^cabinmetal$/), g); }
  for (const X of [-0.27, 0.27]) {
    const by = (up(X, 0.15) ?? -0.2) + 0.013, bz = 0.15, UP = [0, 1, 0];
    for (const k of [-1, 1]) {
      const y = (x, z) => (up(x, z) ?? -0.215) + 0.0015, z = (x, h) => (front(x, h) ?? 0.42) - 0.0015, x1 = X + k * 0.062;
      // shoulder strap: from its anchor plate on the deck behind, over the shell, down the cushion, forward to the buckle
      add(M.steel, at(box(0.058, 0.0075, 0.03, 0.0015), [X + k * 0.05, dk + 0.00375, 0.727])); for (const s of [-1, 1]) add(M.steel, at(cyl(0.0052, 0.003, 0.0055), [X + k * 0.05 + s * 0.019, dk + 0.009, 0.727]), { tint: hex(0xb3b3b3) });
      add(M.cloth, strap([[[X + k * 0.05, dk + 0.0014, 0.72], [0, 1, 0.3]], [[X + k * 0.053, dk + 0.027, 0.64], [0, 1, 0.3]], [[X + k * 0.055, dk + 0.053, 0.56], [0, 1, 0.2]], [[x1, 0.17, 0.478], [0, 1, -0.3]], [[x1, 0.156, 0.436], [0, 0.8, -1]], [[x1, 0.11, z(x1, 0.11)], [0, 0.15, -1]], [[x1, 0.03, z(x1, 0.03)], [0, 0, -1]], [[x1, -0.06, z(x1, -0.06)], [0, 0, -1]], [[x1 - k * 0.004, -0.13, z(x1, -0.13) - 0.004], [0, 0.3, -1]], [[x1 - k * 0.012, -0.178, 0.315], [0, 1, -0.7]], [[X + k * 0.035, y(X + k * 0.035, 0.24) + 0.003, 0.24], UP], [[X + k * 0.012, by - 0.004, bz + 0.022], UP]], 0.044), { tint: WEB });
      // lap strap: from the seat side over the pan
      const x2 = X + k * 0.196; add(M.cloth, strap([[[x2, -0.262, 0.4], [k, 0.2, 0]], [[x2 - k * 0.004, -0.2, 0.365], [k * 0.5, 1, 0]], [[X + k * 0.15, y(X + k * 0.15, 0.3) + 0.002, 0.3], UP], [[X + k * 0.09, y(X + k * 0.09, 0.215) + 0.002, 0.215], UP], [[X + k * 0.02, by - 0.004, bz + 0.004], UP]], 0.046), { tint: WEB });
      // adjusters
      add(M.steel, at(box(0.056, 0.004, 0.03, 0.0015), [x1, -0.02, z(x1, -0.02) - 0.0035], [1.5, 0, 0])); add(M.cloth, at(box(0.05, 0.003, 0.012, 0.0012), [x1, -0.02, z(x1, -0.02) - 0.0065], [1.5, 0, 0]), { tint: BLK });
      add(M.steel, at(box(0.03, 0.004, 0.056, 0.0015), [X + k * 0.105, y(X + k * 0.105, 0.236) + 0.006, 0.236], [0, k * 0.72, 0]));
    }
    add(M.cloth, strap([[[X, -0.272, -0.052], [0, 0.2, -1]], [[X, -0.262, -0.055], [0, 0.4, -1]], [[X, (up(X, 0.075) ?? -0.21) + 0.002, 0.066], [0, 1, -0.25]], [[X, by - 0.005, bz - 0.022], UP]], 0.042), { tint: WEB });
    add(M.steel, at(cyl(0.031, 0.013, 0.033), [X, by + 0.004, bz])); add(M.cloth, at(cyl(0.024, 0.006, 0.026), [X, by + 0.0125, bz]), { tint: BLK }); add(M.steel, at(box(0.04, 0.004, 0.008, 0.0015), [X, by + 0.0165, bz], [0, 0.5, 0]));
  }

  // ---- engraved label plates on the lower panel strip (positions: the source's own <text> labels; breakers: own assignment)
  const L = []; const lab = (x, y, w, h, ...lines) => L.push({ x: x * 1000, y: y * 1000, w, h, lines });
  for (const [x, ...t] of [[-0.3008, 'TURN &', 'BANK'], [-0.284, 'HORIZON'], [-0.267, 'DIREC-', 'TIONAL'], [-0.2503, 'POSITION', 'LIGHTS'], [-0.2333, 'LANDING', 'LIGHT'], [-0.216, 'STROBE', 'LIGHTS'], [-0.199, 'PITOT', 'HEAT'], [-0.182, 'ELECTRIC', 'PUMP'], [0.052, 'SMOKE']]) { lab(x, 0.0168, 15.4, 7.2, ...t); lab(x, 0.0552, 7.5, 3.6, 'ON'); }
  lab(-0.4513, 0.0525, 36, 4.2, 'MASTER SWITCH'); lab(-0.4613, 0.0085, 13.5, 3.6, 'BATTERY'); lab(-0.4413, 0.0085, 18, 3.6, 'ALTERNATOR'); lab(-0.4167, 0.0215, 15.5, 3.6, 'EXCITER'); lab(-0.3742, 0.0075, 24, 3.6, 'PARKING BRAKE'); lab(-0.329, 0.032, 17, 7.2, 'CABIN HEAT', 'PULL FOR HEAT');
  lab(-0.1668, 0.0525, 15.5, 3.6, 'AVIONIC'); lab(-0.1668, 0.0165, 7.5, 3.6, 'OFF'); lab(-0.1449, 0.0535, 20, 6.4, 'TRIM /', 'FLAPS ON'); lab(-0.1449, 0.0165, 20, 3.6, 'AEROBATICS'); lab(-0.0955, 0.0205, 21, 5.2, 'FLAPS'); lab(-0.1135, 0.0452, 8, 3.8, 'UP'); lab(-0.1135, 0.0345, 8, 3.8, 'T/O'); lab(-0.1135, 0.0238, 8, 3.8, 'LDG');
  lab(-0.053, 0.0577, 17, 6.6, 'PANEL', 'LIGHT'); lab(-0.0285, 0.0577, 17, 6.6, 'WARNING', 'LIGHT');
  const CB = ['ALTERNATOR', 'BATTERY', 'FLAPS', 'WARN LT', 'ENG INSTR', 'FUEL QTY', 'STALL', 'COM 1', 'GPS', 'XPDR', 'AUDIO', 'HORIZON', 'STARTER', 'LDG LIGHT', 'TRIM', 'PITOT', 'STROBE', 'AVIONIC', 'EL. PUMP', 'NAV LTS', 'PANEL LT', 'SMOKE', null, null];
  cbs.forEach((c, i) => { if (CB[i]) lab(c.x, c.y > 0.04 ? 0.0597 : 0.0163, 21, 3.7, CB[i]); });
  // letter widths of a bold grotesque (1/1000 em): every legend is fitted into its plate, narrowed first, then made smaller
  const AW = Object.fromEntries('A722 B722 C722 D722 E667 F611 G778 H722 I278 J556 K722 L611 M833 N722 O778 P667 Q778 R722 S667 T611 U722 V667 W944 X667 Y667 Z611 &722 /278 -333 .278 1556 2556'.split(' ').map((q) => [q[0], +q.slice(1)])), em = (t) => [...t].reduce((a, c) => a + (AW[c] || 278), 0) / 1000;
  { const S = 16, W2 = 2048; let x = 4, y = 4, rowH = 0; const svg = [];
    for (const l of L) { const w = Math.round(l.w * S), h = Math.round(l.h * S); if (x + w + 4 > W2) { x = 4; y += rowH + 6; rowH = 0; } Object.assign(l, { px: x, py: y, pw: w, ph: h }); rowH = Math.max(rowH, h); x += w + 6;
      const k = l.lines.length, f0 = k > 1 ? (h - 12) / k / 0.92 : Math.min(h * 0.92, 66), wide = Math.max(...l.lines.map(em)), fh = Math.min(f0, (w - 18) / (wide * 0.8)), esc = (t) => t.replace('&', '&amp;'); svg.push(`<rect x="${l.px}" y="${l.py}" width="${w}" height="${h}" rx="5" fill="#141416"/>`);
      l.lines.forEach((t, i) => { const sx = Math.min(1, (w - 18) / (em(t) * fh)); svg.push(`<text transform="translate(${l.px + w / 2} ${l.py + (h / k) * (i + 0.5) + fh * 0.355 + (k > 1 ? (i ? -2 : 2) : 0)}) scale(${sx.toFixed(4)} 1)" font-family="Arial" font-weight="bold" font-size="${fh.toFixed(2)}" text-anchor="middle" fill="#e9e9e4">${esc(t)}</text>`); }); }
    const H2 = Math.ceil((y + rowH + 4) / 64) * 64, png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W2}" height="${H2}"><rect width="${W2}" height="${H2}" fill="#141416"/>${svg.join('')}</svg>`)).png().toBuffer(); if (has('--dump')) fs.writeFileSync(path.join(ROOT, '_dbg/cap10w/labels.png'), png);
    M.label.setBaseColorTexture(doc.createTexture('cap10label').setImage(new Uint8Array(png)).setMimeType('image/png'));
    const face = new BVH(triangles(doc, (q, m) => /^panel/.test(m.getName()))), P = [], N = [], U = [], J = [];
    for (const l of L) {
      const X = l.x / 1000, Y = l.y / 1000, w = l.w / 2000, h = l.h / 2000; let zf = -9; for (const [a, b] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9], [0, 0]]) { const [t, q] = cast(face, X + a * w, Y + b * h, 0, 0, 0, -1, 0.6); if (q >= 0 && t < 0.31) zf = Math.max(zf, -t); } if (zf < -0.31) { console.log('label off the panel', l.lines.join(' ')); continue; }
      const z = zf + 0.0007, u0 = l.px / W2, u1 = (l.px + l.pw) / W2, v0 = l.py / H2, v1 = (l.py + l.ph) / H2, d2 = 0.0011; let o = P.length / 3;
      P.push(X - w, Y - h, z, X + w, Y - h, z, X + w, Y + h, z, X - w, Y + h, z); N.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1); U.push(u0, v1, u1, v1, u1, v0, u0, v0); J.push(o, o + 1, o + 2, o, o + 2, o + 3);
      for (const [a, b, c, e, n0, n1] of [[-w, -h, w, -h, 0, -1], [w, -h, w, h, 1, 0], [w, h, -w, h, 0, 1], [-w, h, -w, -h, -1, 0]]) { o = P.length / 3; P.push(X + a, Y + b, z - d2, X + c, Y + e, z - d2, X + c, Y + e, z, X + a, Y + b, z); for (let i = 0; i < 4; i++) { N.push(n0, n1, 0); U.push(0.0005, 0.0005); } J.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(J); add(M.label, g); }

  for (const [m, l] of bag) { const g = T.mergeGeometries(l.map((q) => { const i = q.index ? q : T.mergeVertices(q); return i; })); put(m, g, 'own_' + m.getName(), null); }

  // ---- light: worked out over the finished cabin, the exterior keeps out what comes through the walls
  console.log('smooth glass', smoothNormals(doc, (q, m) => /glass/.test(m?.getName() || '')), 'triangles'); remesh(doc, (q) => q.getName() === '_panel|panel', [-0.291, -0.2992], 0.013); packNormals(doc); await io.write(path.join(ROOT, '_dbg/cap10w/pit2.glb'), doc); console.log(cbs.length, 'breakers', L.length, 'labels');
  await light();
}

async function light() {
  const out = path.join(OUT, 'cap10_pit.glb'), bare = path.join(ROOT, '_dbg/cap10w/pit2.glb'), lit = path.join(ROOT, '_dbg/cap10w/pit3.glb');
  if (!has('--nolight')) execFileSync(process.execPath, [path.join(ROOT, 'tools/gltf/cabinlight.mjs'), bare, lit, '--eye', '-0.24,0.43,0.27', '--eye', '0.24,0.43,0.27', '--eye', '0,0.35,-0.05', '--blockers', path.join(OUT, 'cap10.glb'), '--clear', 'col', '--threads', process.env.THREADS || '2', '--low', '1', '--max', '180000', ...(has('--rays') ? ['--rays', process.argv[process.argv.indexOf('--rays') + 1]] : [])], { cwd: ROOT, stdio: 'inherit' });
  if (!has('--nolight')) {
    const d = await io.read(lit); console.log('light evened out at', evenLight(d, (q) => q.getName() === '_panel|panel', 0.016), 'points of the panel');
    // the compass card floats in a dark bowl: at least the light of its window
    for (const q of d.getRoot().listNodes()) if (q.getName() === '_panel|Ball') for (const p of q.getMesh().listPrimitives()) { const a = p.getAttribute('_LIT'), e = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); a.setElement(i, [Math.max(e[0], 0.5), Math.max(e[1], 0.36), e[2], Math.max(e[3], 0.7)]); } }
    await io.write(lit, d);
  }
  fs.copyFileSync(has('--nolight') ? bare : lit, out); // in one go: the simulator may be reading the old one
  console.log('cap10_pit.glb', (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
}

for (const [f, what] of [['cap10', 'exterior'], ['cap10_pit', 'cabin, instrument panel, seats, sticks and pedals']]) fs.writeFileSync(path.join(OUT, `${f}-LICENSE.txt`), `assets/models/${f}.glb
Mudry / Apex CAP 10 C ${what}, a modified version of the FlightGear "Cap10C" (FGAddon,
https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/Cap10C/),
(c) 2011-2012 Flavien Blanc, Clement de l'Hamaide, Christian Thiriot (PATTEN), the PAF team and the FlightGear contributors.
Audio panel GMA 340 by Torsten Dreyer. Directional gyro from the FlightGear Diamond DA40 (Bea Wolf), turn-and-bank gauge from the
FlightGear dhc6 (M. Kraus, Jonathan Schellhase).
Licence: GNU General Public License v2 or later, https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
Changes (December 2026, tools/gltf/pack_cap10.mjs = the complete modification script): sliding canopy separated, windscreen hoop
and the arch behind it resampled, cover between the seats rebuilt, seat shells and panel sheet meshed finer, back cushions, harnesses,
canopy edge frames and label plates added, carpet repainted, circuit breakers separated, display contents left out, cabin daylight
baked, converted to glTF. Not an official Apex / Mudry product.
`);
