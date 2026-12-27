// B-2A Spirit: crew station (assets/models/b2_pit.glb) put together from real parts of other cockpits, laid out after the published
// photographs. Frame = body frame of the flight model (x right, y up, z aft, metres), so its origin is [0, 0, 0].
//   node tools/gltf/pack_jetpit.mjs b2 [--nolight] [--rays 128]
// The packer expects _dbg/jets/work/b2_pit0.glb: importing this file writes an empty one (nothing is converted from FlightGear here).
import fs from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { write } from './kit.mjs';
import { borrow } from './parts.mjs';
import { front, V as PV, mad, ATL, UL } from './b2_front.mjs';
import { pedestal, PF, PW, PH, PY, PZ, QUAD } from './b2_pedestal.mjs';
import { shell, quiltTile, COL, CONS, FLOOR } from './b2_shell.mjs';
import { c17, f15, f15doc, simplify, weldUp } from './b2_parts.mjs';
import { details } from './b2_details.mjs';
import { skinOf, topSkin, hit } from './b2_skin.mjs';

const RAW = '_dbg/jets/work/b2_pit0.glb', BLOCK = '_dbg/jets/work/b2_ext0.glb'; fs.mkdirSync('_dbg/jets/work', { recursive: true });
{ const d = new Document(); d.createBuffer(); d.createScene().addChild(d.createNode('animated')); await new NodeIO().write(RAW, d); }
// the skin round the cabin keeps the light out while it is baked (without the crude interior of the outside model, with its windows open)
// (what lies under the panes belongs to that crude interior: out)
{ const { air, glass } = await skinOf(), under = (t) => { const c = [0, 1, 2].map((k) => (t[0][k] + t[1][k] + t[2][k]) / 3); c[1] += 0.005; return glass.some((g) => hit(c, [0, 1, 0], g) > 0); }, T = topSkin(air, 2.6, -0.6, [-9, -2.6]).filter((t) => !under(t)), d = new Document(), b = d.createBuffer(), P = new Float32Array(T.flat(2)), low = [[-2.4, -0.32, -8.6], [2.4, -0.32, -8.6], [2.4, -0.32, -2.6], [-2.4, -0.32, -8.6], [2.4, -0.32, -2.6], [-2.4, -0.32, -2.6]].flat(), A = new Float32Array([...P, ...low]); d.createScene().addChild(d.createNode('skin|skin').setMesh(d.createMesh().addPrimitive(d.createPrimitive().setMaterial(d.createMaterial('skin').setDoubleSided(true)).setAttribute('POSITION', d.createAccessor().setBuffer(b).setType('VEC3').setArray(A)).setIndices(d.createAccessor().setBuffer(b).setType('SCALAR').setArray(Uint32Array.from({ length: A.length / 3 }, (_, i) => i)))))); await new NodeIO().write(BLOCK, d); }

export const LEVERS = { pilot: [-0.936, 0.352, -5.8], mc: [(QUAD.u - PW / 2) / 1000, PY + 0.012, PZ + (PH - QUAD.v) / 1000] };
const Q17 = [0, 1.196, 18.128], K = [0.018, 0.018, 0.019], G = [0.1, 0.104, 0.1];

async function edit(doc, { sharp, anim }) {
  const R = doc.getRoot(), buf = R.listBuffers()[0], sc = R.listScenes()[0], acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a), mats = {}, mat = (name, rough, metal = 0, ds = false) => (mats[name] ||= doc.createMaterial(name).setRoughnessFactor(rough).setMetallicFactor(metal).setDoubleSided(ds));
  const prim = (g, m) => { const n = g.P.length / 3, p = doc.createPrimitive().setMaterial(m).setIndices(acc(new Uint32Array(g.I), 'SCALAR')).setAttribute('POSITION', acc(Float32Array.from(g.P), 'VEC3')).setAttribute('NORMAL', acc(Float32Array.from(g.N), 'VEC3')); if (g.U) p.setAttribute('TEXCOORD_0', acc(Float32Array.from(g.U), 'VEC2')); if (g.C) { const C = new Float32Array(n * 4); for (let i = 0; i < n; i++) C.set([g.C[i * 3], g.C[i * 3 + 1], g.C[i * 3 + 2], 1], i * 4); p.setAttribute('COLOR_0', acc(C, 'VEC4')); } return p; };
  const fixed = (name, g, m) => sc.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim(g, m)))), moving = (inst, obj, g, m, fg) => anim.addChild(doc.createNode(`${inst}|${obj}`).setExtras({ inst, obj, fg }).setMesh(doc.createMesh(obj).addPrimitive(prim(g, m))));
  // same corners once
  const pack = (S, uv) => { const map = new Map(), o = { P: [], N: [], C: [], I: [], ...(uv ? { U: [] } : {}) }; for (let i = 0; i < S.P.length / 3; i++) { const p = S.P.slice(i * 3, i * 3 + 3), n = S.N.slice(i * 3, i * 3 + 3), c = S.C.slice(i * 3, i * 3 + 3), u = uv ? S.U.slice(i * 2, i * 2 + 2) : [], k = [...p.map((x) => Math.round(x * 2e4)), ...n.map((x) => Math.round(x * 60)), ...c.map((x) => Math.round(x * 400)), ...u.map((x) => Math.round(x * 500))].join(); let j = map.get(k); if (j === undefined) { j = map.size; map.set(k, j); o.P.push(...p); o.N.push(...n); o.C.push(...c); if (uv) o.U.push(...u); } o.I.push(j); } return o; };

  // ---- panels, pedestal, overhead
  await write(doc, front().K, sharp, { name: 'b2_front', inst: 'b2', rough: 0.62, bg: '#4b5154' }); const S = await shell(sharp); await write(doc, pedestal(S.roof).K, sharp, { name: 'b2_ped', inst: 'b2', rough: 0.62, bg: '#34393c' });

  // ---- cabin
  details(S); fixed('b2_metal', pack(S.metal), mat('b2_metal', 0.66)); fixed('b2_dark', pack(S.dark), mat('b2_dark', 0.8)); const qm = mat('b2_quilt', 0.9); qm.setBaseColorTexture(doc.createTexture('b2_quilt').setMimeType('image/png').setImage(await quiltTile(sharp))); fixed('b2_quilt', pack(S.quilt, true), qm);

  // ---- throttles: C-17, once at the pilot's left hand, once on the pedestal
  const inQ = (re) => (i, n, p) => re.test(p + '/' + n) && /Throttle_quadrant\.004/.test(p + '/' + n), paint = [[/YokePlastic/, K], [/COCKPIT PANELS/, G]], PIV = [0, 1.172, 18.2], k = 0.92, tm = mat('b2_levers', 0.5);
  for (const [w, o] of Object.entries(LEVERS)) {
    const fit = (p) => [o[0] - (p[0] - Q17[0]) * k, o[1] + (p[1] - Q17[1]) * k, o[2] - (p[2] - Q17[2]) * k]; if (w === 'mc') fixed('b2_quad_' + w, await c17({ nodes: (i, n, p) => /Throttle_quadrant\.00[23]$/.test(n), paint, fit, tol: 0.0004 }), tm); else fixed('b2_quad_' + w, await c17({ nodes: (i, n, p) => /Throttle_quadrant\.00[234]$/.test(n), paint, fit, tol: 0.0004 }), tm);
    // (the C-17 counts from its left: x to the left)
    for (let i = 0; i < 4; i++) moving('b2', `lever_${w}_${i + 1}`, await c17({ nodes: inQ(new RegExp(`Throttle_${i + 1}\\b`)), paint, fit, tol: 0.0005 }), tm, [{ t: 'rotate', p: `b2/thr/${i + 1}`, interp: [[0, 17], [1, -24]], c: fit(PIV), a: [1, 0, 0] }]);
  }

  // ---- console panels of the F-15 on the side consoles and behind on the pedestal
  const D15 = await f15doc(), src = D15.getRoot().listTextures().find((t) => /all-interior/.test(t.getName())) || D15.getRoot().listTextures()[0], pm = mat('b2_consoles', 0.6); pm.setBaseColorTexture(doc.createTexture('b2_consoles').setMimeType(src.getMimeType()).setImage(src.getImage())); const st = { P: [], N: [], U: [], I: [] }; let serial = 0;
  const y1 = 0.688 - 0.663, y0 = CONS.y + 0.003; void y1;
  // [name, box of the original, height of its foot]
  const RI = [0.27, 0.4235], RO = [0.4235, 0.56], LI = [-0.4195, -0.27], LO = [-0.56, -0.4195], P15 = { oxygen: [RI, -5.76, -5.679, 0.663], nav: [RI, -5.592, -5.416, 0.663], iffR: [RI, -5.416, -5.3255, 0.663], compass: [RI, -5.3255, -5.26, 0.663], ecs: [RO, -5.76, -5.618, 0.663], temp: [RO, -5.618, -5.551, 0.663], lights: [RO, -5.551, -5.379, 0.663], ecm: [RO, -5.379, -5.325, 0.663], ils: [LI, -5.77, -5.6795, 0.65], cas: [LI, -5.6795, -5.6135, 0.65], ext: [LI, -5.385, -5.317, 0.65], radio: [LI, -5.317, -5.123, 0.65], ky: [LI, -5.123, -5.06, 0.65], misc: [LO, -5.76, -5.644, 0.65], fuel: [LO, -5.644, -5.5235, 0.65], radar: [LO, -5.5235, -5.3485, 0.65], rwr: [LO, -5.3485, -5.3215, 0.65], iffL: [LO, -5.3215, -5.24, 0.65] };
  const EDGE = { ri: 0.284, ro: 0.4255, li: -0.417, lo: -0.541 }, W15 = { i: 0.1375, o: 0.1215 };
  // puts panel n with its left edge at x and its front edge at z; returns the z behind it
  const lay = async (n, x, z, y = y0) => { const [bx, za, zb, foot] = P15[n], inner = bx === RI || bx === LI, x0 = bx === RI ? EDGE.ri : bx === RO ? EDGE.ro : bx === LI ? EDGE.li : EDGE.lo, box = [bx[0], bx[1], 0.6, 0.72, za, zb]; const list = await f15({ box, at: [x - x0, y - foot, z - za - 0.008], skip: /panelscrews|-lit$|unlit/, screws: true }); let deep = -9, moved = 0;
    for (const q of list) { if (!/all-interior/.test(q.mat.getName())) continue; for (let i = 2; i < q.P.length; i += 3) deep = Math.max(deep, q.P[i]); const fg = q.fg.filter((r) => /^(rotate|translate|knob|pick|slider|spin)$/.test(r.t)); const has = fg.some((r) => r.act || r.p); if (!has) { const o = st.P.length / 3, r = await simplify(weldUp({ P: q.P, N: q.N, U: q.U, I: q.I }), 0.0005); for (const c of ['P', 'N', 'U']) for (const v of r[c]) st[c].push(v); for (const i of r.I) st.I.push(i + o); } else { moved++; const g = await simplify(weldUp({ P: q.P, N: q.N, U: q.U, I: q.I }), 0.00015); moving('f15', `${q.obj}#${++serial}`, g, pm, fg); } } void moved; void inner; void W15; return deep + 0.004; };
  const col = async (x, z, L, y) => { for (const n of L) z = typeof n === 'number' ? z + n : await lay(n, x, z, y); return z; };
  const ends = {}; ends.pi = await col(-1.0045, -6.135, ['ils', 'cas', 0.302, 'ext', 'radio', 'oxygen']); ends.po = await col(-1.1295, -6.135, ['ecs', 'temp', 'fuel', 'lights', 'misc']); ends.mi = await col(0.867, -6.135, ['nav', 'iffR', 'radio', 'ky', 'ils', 'oxygen']); ends.mo = await col(1.008, -6.135, ['radar', 'rwr', 'ecm', 'iffL', 'lights', 'fuel']);
  const pz = PZ + PH / 1000 + 0.012, py = PY - 0.012; ends.p1 = await col(-0.2165, pz, ['radio', 'cas', 'compass'], py); ends.p2 = await col(-0.0688, pz, ['nav', 'oxygen', 'ext'], py); ends.p3 = await col(0.079, pz, ['iffR', 'ils', 'ky', 'compass'], py);
  fixed('b2_consoles', st, pm); console.log('consoles:', st.I.length / 3, 'fixed,', serial, 'moving parts, ends', JSON.stringify(ends, (a, b) => (typeof b === 'number' ? +b.toFixed(3) : b)));

  // ---- seats: ACES II of the F-22A by Grinnelli Designs, both with the same picture
  for (const [n, x] of [['l', -0.55], ['r', 0.55]]) await borrow(doc, sharp, { from: '_dbg/f22x/pit_raw.glb', nodes: /F22_ACES_II$/, name: `aces2_seat_${n}`, tex: n === 'l' ? { map: '_dbg/jets/f22seat/f22_aces_ii.png', nrm: '_dbg/jets/f22seat/f22_aces_ii_nrm.png' } : {}, at: [x, 1.02, -5.36], tol: 0.0018 });
  { const L = R.listMaterials(), a = L.find((m) => m.getName() === 'aces2_seat_l'); for (const n of R.listNodes()) if (n.getName() === 'aces2_seat_r') for (const p of n.getMesh().listPrimitives()) p.setMaterial(a); }

  // ---- sticks: mast of the F-15, grip of the F-16; pedals of the F-15
  const gm = mat('b2_grip', 0.55), Ks = [0.02, 0.02, 0.022], gp = [[/Pickle|Trigger/, [0.42, 0.018, 0.015]], [/Trim$/, [0.16, 0.165, 0.17]], [/Missile-Step/, [0.3, 0.3, 0.3]], [/Target-Man|Pinky/, [0.07, 0.07, 0.075]], [/static/, [0.05, 0.052, 0.056]], [/./, Ks]], GS = await simplify(weldUp(await grip(gp)), 0.0004), mast = (await f15({ box: [-0.1, 0.1, 0.4, 0.68, -5.6, -5.4], only: /stick-mast$/ })), ped = await f15({ box: [-0.32, 0.32, 0.4, 0.75, -6.2, -5.9], only: /rudder-pedal/ });
  for (const [s, x] of [['p', -0.55], ['m', 0.55]]) {
    const o = [x, -0.02, -5.94], base = [x, -0.13, -5.94], tilt = [{ t: 'rotate', p: 'b2/stick/pitch', interp: [[-1, -11], [1, 11]], c: base, a: [1, 0, 0] }, { t: 'rotate', p: 'b2/stick/roll', interp: [[-1, 11], [1, -11]], c: base, a: [0, 0, 1] }];
    moving('b2', `stick_grip_${s}`, { ...GS, P: GS.P.map((v, i) => v + [o[0] - 0.034, o[1] + 0.262, o[2]][i % 3]) }, gm, tilt); for (const m of mast) moving('b2', `stick_mast_${s}`, { P: m.P.map((v, i) => v + [o[0] + 0.015, o[1] - 0.56, o[2] + 5.514][i % 3]), N: m.N, U: m.U, I: m.I }, pm, tilt);
    for (const m of ped) { const L = /left/.test(m.obj); moving('b2', `pedal_${s}_${L ? 'l' : 'r'}`, { P: m.P.map((v, i) => v + [x, -0.56, -0.56][i % 3]), N: m.N, U: m.U, I: m.I }, pm, [{ t: 'translate', p: 'b2/stick/yaw', f: L ? 0.05 : -0.05, a: [0, 0, 1] }]); }
  }
  for (const t of R.listTextures()) if (!t.getImage()) t.dispose(); void mad; void ATL; void UL; void PV; void PF; void COL; void FLOOR; void simplify;
}
async function grip(paint) { const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions'); const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read('_dbg/jets/work/f16stick.glb'), o = { P: [], N: [], C: [], I: [] }, v = [];
  for (const n of src.getRoot().listNodes()) { if (!n.getMesh()) continue; const c = paint.find(([re]) => re.test(n.getName())); if (!c) continue; for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'), b = p.getAttribute('NORMAL'), x = p.getIndices(), o0 = o.P.length / 3, W = n.getWorldMatrix(), raw = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); const q = [0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]); raw.push(q); o.P.push(...q); o.N.push(...b.getElement(i, v).slice(0, 3)); o.C.push(...c[1]); } for (let i = 0; i < x.getCount(); i += 3) { const t = [0, 1, 2].map((k) => x.getScalar(i + k)); if (!t.some((k) => raw[k][2] > -0.062 && raw[k][2] < 0.08)) continue; o.I.push(...t.map((k) => k + o0)); } } } return o; }

export default {
  pit: {
    title: 'B-2A crew station, assembled for T-Flight after published photographs: panels, pedestal and cabin T-Flight. Throttle quadrants: C-17 cockpit by Delta Simulations (CC BY-NC 4.0). Console panels, stick masts and pedals: FlightGear F-15 by Richard Harrison, Enrique Laso ("Flying toaster"), Nikolai V. Chr., Joshua Davidson (GPL-2.0-or-later). ACES II seats: F-22A Raptor of Grinnelli Designs (https://github.com/grinnellidesigns/f-22a, GPL-3.0-or-later). Stick grips: FlightGear F-16 by Nikolai V. Chr. and contributors (GPL-2.0-or-later)',
    license: 'Parts under their own licences: CC BY-NC 4.0 (throttles; not for sale), GPL-2.0-or-later (consoles, grips), GPL-3.0-or-later (seats). https://sourceforge.net/p/flightgear/fgaddon/HEAD/tree/trunk/Aircraft/F-15/',
    eyes: [[-0.55, 0.95, -5.55], [0.55, 0.95, -5.55], [0, 1.1, -5.2]], sharpTex: /b2_front|b2_ped|b2_consoles/, noBlock: /^none$/, edit, bake: ['--split', '0.42', '--fine', '0.05', '--max', '178000'],
  },
  title: 'B-2A crew station', license: 'see b2_pit-LICENSE.txt',
};
void fs;
