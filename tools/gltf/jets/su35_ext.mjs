// Outside of the Su-35S: the Su-27SK model changed (called from su35.mjs, key edit)
//   - every control surface, both rudders and both nozzles get a property of their own (sim/f22/su35aircraft.js)
//   - the air brake on the back stays shut (the Su-35S moves its rudders apart)
//   - missiles: one name per station, S0 .. S9
//   - no sensor ball in the middle, a bigger one ahead of the windscreen on the right, camera on the left; shorter, thicker tail
//     sting (21.9 m over all); longer nozzles behind a ring that swings with them; no tall aerials, four air data probes
//   - curved surfaces made finer (su35_mesh.mjs)
//   - landing gear, its doors and bays: su35_gear.mjs
import { readFile } from 'node:fs/promises';
import * as THREE from '../../../vendor/three/build/three.module.js';
import { put, refine, shape, arcs } from './su35_mesh.mjs';
import { box, circle, lathe, move, rounded, solid } from './su35_kit.mjs';
import { repack } from './su35_atlas.mjs';
import { carve, face, topAt, wall } from './su35_cut.mjs';
import { gear } from './su35_gear.mjs';
const S = [[0, 'R-27R', 0, 11.93], [1, 'R-27R', 0, 16.4], [2, 'R-27R', -4.836, 14.4], [3, 'R-27R', 4.836, 14.4], [4, 'R-73', -6.49, 15.3], [5, 'R-73', 6.49, 15.3], [6, 'R-73', -7.57, 15.9], [7, 'R-73', 7.57, 15.9], [8, 'R-27R', -1.235, 13.9], [9, 'R-27R', 1.235, 13.9]];
const cent = (n) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], v = []; for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], v[k]); b[k + 3] = Math.max(b[k + 3], v[k]); } } } return [0, 1, 2].map((k) => (b[k] + b[k + 3]) / 2); };
// nozzle: one hinge line, canted 32 deg, so that the jet swings in a plane that leans outwards (up and out, down and in)
const CANT = (32 * Math.PI) / 180, HINGE = (sx) => ({ c: [sx < 0 ? -1.277 : 1.263, -0.196, 19.0], a: [Math.cos(CANT), -sx * Math.sin(CANT), 0] }); // + = down and in

export async function ext(doc, { sharp } = {}) {
  // standard paint: "red 02" (tools/gltf/jets/su35_paint.py); the other schemes are pictures for skins.js
  for (const t of doc.getRoot().listTextures()) if (/^Su-27_Flanker_P01/.test(t.getName())) t.setImage(new Uint8Array(await readFile('assets/skins/su35/r02.webp'))).setMimeType('image/webp');
  const anim = doc.getRoot().listNodes().find((n) => n.getName() === 'animated'), one = (n, prop) => { const e = n.getExtras(), r = e.fg.find((a) => a.t === 'rotate'); n.setExtras({ ...e, fg: [{ ...r, p: prop }] }); }; let k = 0;
  // glass of canopy and windscreen: a material of its own
  const glass = doc.createMaterial('su35_glass').setAlphaMode('BLEND').setBaseColorFactor([1, 1, 1, 0.3]).setDoubleSided(true); for (const n of anim.listChildren()) if (/\|(canopy\.glass|object\.001)$/.test(`|${n.getExtras().obj}`)) for (const p of n.getMesh().listPrimitives()) p.setMaterial(glass);
  const OWN = { 'interior|ELV_Elevon_Left': 'su35/stabL', 'interior|ELV_Elevon_Right': 'su35/stabR', 'interior|WNG_Left_Flaperon': 'su35/flapL', 'interior|WNG_Right_Flaperon': 'su35/flapR', 'interior|TF_Left_Rudder': 'su35/rudL', 'interior|TF_Right_Rudder': 'su35/rudR' };
  for (const n of anim.listChildren()) {
    const e = n.getExtras(), key = `${e.inst}|${e.obj}`; if (!n.getMesh()) continue; if (OWN[key]) { one(n, OWN[key]); k++; continue; } if (key === 'interior|HULL_Speedbrake_Outer') { n.setExtras({ ...e, fg: [{ t: 'keep' }] }); k++; continue; }
    if (e.inst === 'NozzleL') { const x = cent(n)[0], h = HINGE(Math.sign(x)); n.setExtras({ inst: x < 0 ? 'NozL' : 'NozR', obj: e.obj, fg: [...e.fg.map((a) => (a.t === 'rotate' ? { ...a, p: 'su35/petal', interp: [[0, 15], [1, 0]] } : a)), { t: 'rotate', p: x < 0 ? 'su35/nozL' : 'su35/nozR', f: 1, ...h }] }); k++; continue; }
    if (/^R-(73|27R)$/.test(e.inst)) { const c = cent(n), s = S.filter((q) => q[1] === e.inst).sort((a, b) => Math.hypot(a[2] - c[0], (a[3] - c[2]) / 3) - Math.hypot(b[2] - c[0], (b[3] - c[2]) / 3))[0]; if (Math.abs(s[2] - c[0]) > 0.6 || Math.abs(s[3] - c[2]) > 2.6) { n.dispose(); continue; } n.setExtras({ inst: `S${s[0]}`, obj: e.inst, fg: [{ t: 'keep' }] }).setName(`S${s[0]}|${e.inst}`); k++; }
  }
  console.log('su35 outside:', k, 'parts with own properties');
  // ---- shape
  const by = (re) => anim.listChildren().filter((n) => n.getMesh() && re.test(`${n.getExtras().inst}|${n.getExtras().obj}`)), prims = (re) => by(re).flatMap((n) => n.getMesh().listPrimitives()), hull = prims(/^interior\|HULL_Hull_Upper\.001$/), sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, top = (x, z) => 0.944 + (z - 3.2) * 0.105 - x * x * 0.85;
  shape(doc, hull, (v) => { let [x, y, z] = v.p, hit = false; if (z > 3.22 && z < 3.73 && Math.abs(x) < 0.3 && y > top(x, z)) { y = top(x, z); hit = true; } if (z > 19.05 && Math.abs(x) < 0.62) { const f = 1 + 0.24 * sm(19.05, 20.1, z), cy = 0.07; x *= f; y = cy + (y - cy) * f; z = 19.05 + (z - 19.05) * ((21.9 - 19.05) / (22.083 - 19.05)); hit = true; } if (z < 3.2) { const f = 1 + 0.035 * sm(0.1, 1.6, z) * (1 - sm(2.4, 3.2, z)), cy = 0.15; x *= f; y = cy + (y - cy) * f; hit = true; } v.p = [x, y, z]; return hit; });
  // fins: level tip as on the Su-35S (the one of the Su-27 falls away to the rear), leading edge stays straight
  { const LE = (y) => 14.816 + (y - 0.6) * 0.88, TE = 18.33, y0 = 3.2; shape(doc, hull, (v) => { const [x, y, z] = v.p, ax = Math.abs(x); if (ax < 1.9 || ax > 2.5 || y <= y0 || z < 17 || z > 18.34) return false; const u = Math.max(0, Math.min(1, (z - LE(y)) / (TE - LE(y)))), y1 = y0 + ((y - y0) * (0.4 + 0.06 * u)) / (0.583 - 0.263 * u); v.p = [x, y1, LE(y1) + u * (TE - LE(y1))]; return true; }); }
  shape(doc, prims(/^Noz[LR]\|(inner|outer)nozzle/), (v) => { if (v.p[2] > 19.176) v.p[2] = 19.176 + (v.p[2] - 19.176) * 1.5; return false; });
  { // petals: burnt steel, a little lighter towards the lips, each one a little different; inside sooty and brown
    let i = 0; for (const n of doc.getRoot().listNodes()) { const x = n.getExtras(); if (!/^Noz[LR]$/.test(x.inst || '') || !/nozzle/.test(x.obj || '') || !n.getMesh()) continue; const out = /^outer/.test(x.obj), k = 1 + (((i++ * 7) % 5) - 2) * 0.09; for (const p of n.getMesh().listPrimitives()) { const A = p.getAttribute('POSITION'), c = new Float32Array(A.getCount() * 4), v = []; for (let j = 0; j < A.getCount(); j++) { A.getElement(j, v); const f = Math.max(0, Math.min(1, (v[2] - 19.05) / 0.95)); c.set((out ? [0.07 + 0.05 * f, 0.063 + 0.045 * f, 0.062 + 0.04 * f] : [0.17 - 0.06 * f, 0.14 - 0.05 * f, 0.1 - 0.03 * f]).map((y) => y * k).concat(1), j * 4); } p.setAttribute('COLOR_0', doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC4').setArray(c)); } }
  }
  { const [a, b] = arcs(doc, prims(/^interior\|(GLS_Canopy_Rear\.001|canopy\.glass|object\.001)$/)); console.log(`canopy frame: ${a} -> ${b} triangles`); }
  const [n0, n1] = refine(doc, prims(/^interior\|(HULL_|Canopy|GLS_|canopy\.glass|object\.001|ELV_|WNG_|TF_|Gear-Door)/), { tol: 0.0018, passes: 4 }), [m0, m1] = refine(doc, prims(/^(R-73|R-27R|S\d)\|/), { tol: 0.0025, passes: 1 }); console.log(`curved surfaces: ${n0} -> ${n1} triangles, missiles ${m0} -> ${m1}`);
  // ---- leading-edge flaps (hinge on the upper skin: nothing opens when they droop) and flaperons as far out as on the Su-35S
  const skin = prims(/^interior\|HULL_Hull_Upper\.001$/), part = (obj, T, fg) => { const p = doc.createPrimitive().setMaterial(skin[0].getMaterial()); put(doc, p, T); anim.addChild(doc.createNode(`interior|${obj}`).setExtras({ inst: 'interior', obj, fg }).setMesh(doc.createMesh().addPrimitive(p))); }, unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
  for (const sx of [-1, 1]) {
    const X = (p) => p[0] * sx, zh = (x) => 11.68 + (x - 2.8) * 0.832, x0 = 2.8, x1 = 7.0, F = [(p) => zh(X(p)) - p[2], (p) => X(p) - x0, (p) => x1 - X(p)], T = carve(doc, skin, { sx, f: F, box: [x0, x1, 10.6, 15.4], y: [0.2, 0.62] }), a = topAt(T, F[0], x0), b = topAt(T, F[0], x1), out = unit(b.map((q, k) => q - a[k]));
    const W = [...wall(T, F[0], unit([0, 0, -1])), ...face(T, F[1], [sx, 0, 0]), ...face(T, F[2], [-sx, 0, 0])]; part(sx < 0 ? 'LEF_Left' : 'LEF_Right', [...T, ...face(T, F[1], [-sx, 0, 0]), ...face(T, F[2], [sx, 0, 0])], [{ t: 'rotate', p: sx < 0 ? 'su35/slatL' : 'su35/slatR', f: -sx, c: a, a: out }]);
    const zf = (x) => 15.931 + (x - 5.547) * 0.4345, y0 = 5.55, y1 = 6.62, G = [(p) => p[2] - zf(X(p)), (p) => X(p) - y0, (p) => y1 - X(p)], Q = carve(doc, skin, { sx, f: G, box: [y0, y1, 15.7, 17.2], y: [0.2, 0.62] }), old = by(sx < 0 ? /WNG_Left_Flaperon$/ : /WNG_Right_Flaperon$/)[0].getExtras().fg;
    W.push(...wall(Q, G[0], [0, 0, 1]), ...face(Q, G[2], [-sx, 0, 0])); part(sx < 0 ? 'FLAPX_Left' : 'FLAPX_Right', [...Q, ...wall(Q, G[0], [0, 0, -1]), ...face(Q, G[1], [-sx, 0, 0]), ...face(Q, G[2], [sx, 0, 0])], old); part(sx < 0 ? 'WALLS_Left' : 'WALLS_Right', W, [{ t: 'keep' }]);
    console.log(`wing ${sx}: leading-edge flap ${T.length} triangles, hinge ${a.map((q) => q.toFixed(3))} to ${b.map((q) => q.toFixed(3))}, flaperon piece ${Q.length}, walls ${W.length}`);
  }
  // ---- added parts, plain materials
  const buf = doc.getRoot().listBuffers()[0], acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a), MAT = {}, mat = (n, c, r, m) => (MAT[n] ||= doc.createMaterial(n).setBaseColorFactor([...c, 1]).setRoughnessFactor(r).setMetallicFactor(m)), add = (inst, obj, g, m, fg = [{ t: 'keep' }]) => { const I = new Uint32Array(g.P.length).map((_, i) => i), p = doc.createPrimitive().setMaterial(m).setIndices(acc(I, 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(g.P.flat()), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(g.N.flat()), 'VEC3')); anim.addChild(doc.createNode(`${inst}|${obj}`).setExtras({ inst, obj, fg }).setMesh(doc.createMesh().addPrimitive(p))); };
  const metal = mat('su35_metal', [0.13, 0.12, 0.115], 0.42, 0.8), black = mat('su35_black', [0.018, 0.019, 0.021], 0.6, 0), lens = mat('su35_lens', [0.03, 0.026, 0.018], 0.05, 0.55), grey = mat('su35_aerial', [0.36, 0.4, 0.43], 0.5, 0), join = (...L) => ({ P: L.flatMap((g) => g.P), N: L.flatMap((g) => g.N) }), T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), lz = (Q, n, cr) => lathe(Q, n, cr); // lathe: axis z, w = z
  for (const sx of [-1, 1]) { const h = HINGE(sx), [cx, cy, hz] = h.c; add(sx < 0 ? 'NozL' : 'NozR', 'ring', move(lz([[0.47, 18.72 - hz], [0.545, 18.78 - hz], [0.578, 18.9 - hz], [0.588, 19.0 - hz], [0.58, 19.1 - hz], [0.552, 19.18 - hz], [0.552, 19.21 - hz], [0.566, 19.215 - hz], [0.566, 19.25 - hz], [0.53, 19.26 - hz]], 40, 30), T(cx, cy, hz)), metal, [{ t: 'rotate', p: sx < 0 ? 'su35/nozL' : 'su35/nozR', f: 1, ...h }]); }
  // sensor ball on the right, camera on the left
  { const x = 0.165, z = 3.47, y = top(x, z) + 0.066, r = 0.118, B = []; for (let i = 0; i <= 14; i++) { const a = -Math.PI / 2 + (i / 14) * Math.PI; B.push([Math.max(0.0001, Math.cos(a) * r), Math.sin(a) * r]); } add('interior', 'irst', move(lz(B, 28, 80), T(x, y, z)), lens); const up = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(x, y - 0.13, z + 0.012); add('interior', 'irst.base', join(move(lz([[0.15, 0], [0.14, 0.05], [0.124, 0.075], [0.117, 0.078]], 28), up), move(lz([[0.121, 0], [0.126, 0.02], [0.112, 0.085], [0.06, 0.16], [0.0001, 0.19]], 24, 60), T(x, y - 0.012, z + 0.03))), black);
    const xl = -0.21, zl = 3.42, yl = top(xl, zl) + 0.03; add('interior', 'cam', move(lz([[0.0001, 0.3], [0.05, 0.22], [0.066, 0.08], [0.064, 0.0], [0.052, -0.006]], 20, 50), T(xl, yl, zl)), black); add('interior', 'cam.lens', move(lz([[0.052, -0.002], [0.04, -0.016], [0.0001, -0.024]].reverse(), 20, 60), T(xl, yl, zl)), lens); }
  // blade aerials (z along the aircraft, height) and probes at the nose
  const blade = (x, y, z, h, l, th = 0.022, sw = 0.55) => { const s1 = Math.sign(h), Q = [[z, y - s1 * 0.03], [z + l, y - s1 * 0.03], [z + l * 0.92, y + h], [z + l * sw, y + h]], P = s1 > 0 ? Q : Q.slice().reverse(), g = solid(rounded(P, 0.012, 2), null, 0, th / 2, 0.006, 1), M1 = new THREE.Matrix4().set(0, 0, 1, x, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1), M2 = new THREE.Matrix4().set(0, 0, -1, x, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1); return join(move(g, M1), move(g, M2)); };
  add('interior', 'aerials', join(blade(0, 1.262, 8.35, 0.16, 0.24), blade(0, 1.06, 10.9, 0.2, 0.26), blade(0, -0.265, 4.6, -0.15, 0.2), blade(0, -0.33, 2.95, -0.09, 0.16)), grey);
  { const L = []; for (const sx of [-1, 1]) for (const [x, y, z, o] of [[0.505, 0.02, 2.45, -0.02], [0.548, 0.3, 2.3, 0.02]]) { const X = sx * (x + 0.062), Y = y + o; L.push(move(lz([[0.0001, -0.2], [0.006, -0.19], [0.0105, -0.12], [0.0115, 0.02], [0.008, 0.04], [0.0001, 0.045]], 10, 40), T(X, Y, z)), move(lz([[0.012, 0], [0.0095, 0.075]], 10), new THREE.Matrix4().makeRotationY(sx * Math.PI / 2).setPosition(sx * (x - 0.01), Y, z))); } add('interior', 'probes', join(...L), metal); }
  if (sharp) await gear(doc, { sharp, anim, hull }); // new legs, wheels, doors and bays
  // small parts (weapons, seat): one picture
  if (sharp) await repack(doc, sharp, { tex: /^atlas/, name: 'parts', width: 2048 });
}
