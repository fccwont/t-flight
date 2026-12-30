// F/A-18C Hornet: FlightGear F/A-18C of the FGUK group (StuartC, Mathias Froehlich and contributors), GPL-2.0, in the paint of the
// U.S. Navy's Blue Angels. Its legs, ailerons and wheels get the movements that are missing in the source (f18_gear.mjs).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { gear, rims } from './f18_gear.mjs';
import { pit } from './f18_pit.mjs';
export const PAINT = ['fuselage', 'wing-stab', 'rudder'], BA = '_dbg/f18/src/Models/Liveries/BA/';
// the paint as on photographs: the blue a little more towards violet, the yellow golden
export function real(r, g, b) {
  if (b > r * 1.35 && b > 30) { const k = Math.min(1, (b / Math.max(1, r) - 1.35) / 0.8); return [r + 4 * k, g * (1 - 0.2 * k), b * (1 - 0.05 * k)]; }
  if (r > b * 1.7 && g > b * 1.4 && r > 90) return [Math.min(255, r * 1.05), g * 1.06, b * 0.62]; return [r, g, b];
}
export async function tint(sharp, file, fn = real) { const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }); for (let i = 0; i < data.length; i += 3) { const c = fn(data[i], data[i + 1], data[i + 2]); for (let k = 0; k < 3; k++) data[i + k] = c[k]; } return sharp(data, { raw: info }); }
const MOVES = { // what the source moves with the flaps or not at all: own properties, one for each side (sim/f22/f18aircraft.js)
  Stabilizer: (e, s) => [{ ...e.fg.find((a) => a.t === 'rotate'), p: `f18/stab-${s}` }],
  Aileron: (e, s) => e.fg.map((a) => (a.p === 'surface-positions/flap-pos-norm' ? { ...a, p: `f18/ail-${s}` } : a)),
  Rudder: (e, s) => e.fg.map((a) => (a.p === 'surface-positions/rudder-pos-norm' ? { ...a, p: `f18/rud-${s}` } : a)),
};
// the pilot: the figure of the F-14's ejection model (GPL-2.0-or-later, _dbg/f14/crew/crew2.glb by ac2glb.mjs), sitting at the eye point of
// this cockpit, in the blue flight suit and the golden helmet of the team; colours in the corners of the triangles, one part 'pilot|figure'
const SUIT = [0.0125, 0.026, 0.115], GOLD = [0.56, 0.31, 0.055], DARK = [0.012, 0.015, 0.024];
async function figure(doc, sharp, shift = [0, 0.985, 1.63]) {
  const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read('_dbg/f14/crew/crew2.glb'), buf = doc.getRoot().listBuffers()[0], anim = doc.getRoot().listNodes().find((n) => n.getName() === 'animated'), px = new Map();
  for (const t of src.getRoot().listTextures()) { const { data, info } = await sharp(t.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); px.set(t, { data, w: info.width, h: info.height }); }
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a), P = [], N = [], C = [], I = [];
  const wear = (o) => (/helmet/.test(o) ? GOLD : /visor/.test(o) ? DARK : /^(L-chest|L-collar|LL-(arm|leg|thigh)|LR-(arm|leg|tigh))/.test(o) ? SUIT : /harness|jacket|Boot|hand|thumb|wrist|A1_|light/.test(o) ? DARK : null);
  for (const n of src.getRoot().listNodes()) {
    const e = n.getExtras(); if (e.inst !== 'pilot' || !n.getMesh()) continue; const W = n.getWorldMatrix(), to = wear(e.obj);
    for (const p of n.getMesh().listPrimitives()) {
      const a = p.getAttribute('POSITION'), b = p.getAttribute('NORMAL'), u = p.getAttribute('TEXCOORD_0'), c = p.getAttribute('COLOR_0'), T = px.get(p.getMaterial().getBaseColorTexture()), f = p.getMaterial().getBaseColorFactor(), o = P.length / 3, v = [], x = p.getIndices(), all = [];
      for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, v); P.push(...[0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k] + shift[k])); N.push(...b.getElement(i, v).slice(0, 3)); let k = [1, 1, 1];
        if (T && u) { u.getElement(i, v); const X = Math.min(T.w - 1, Math.max(0, Math.floor((v[0] - Math.floor(v[0])) * T.w))), Y = Math.min(T.h - 1, Math.max(0, Math.floor((v[1] - Math.floor(v[1])) * T.h))), q = (Y * T.w + X) * 4; k = [0, 1, 2].map((j) => lin(T.data[q + j] / 255)); }
        if (c) { c.getElement(i, v); k = k.map((q, j) => q * v[j]); } all.push(k.map((q, j) => q * f[j]));
      }
      const mean = all.reduce((q, k) => q + (k[0] + k[1] + k[2]) / 3, 0) / all.length || 1; for (const k of all) { const l = Math.min(1.7, Math.max(0.5, (k[0] + k[1] + k[2]) / 3 / mean)); C.push(...(to ? to.map((q) => q * l) : k), 1); }
      for (let i = 0; i < x.getCount(); i++) I.push(x.getScalar(i) + o);
    }
  }
  const mat = doc.createMaterial('crew').setRoughnessFactor(0.8).setMetallicFactor(0).setDoubleSided(true);
  anim.addChild(doc.createNode('pilot|figure').setExtras({ inst: 'pilot', obj: 'figure', fg: [] }).setMesh(doc.createMesh('figure').addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')).setAttribute('COLOR_0', acc(new Float32Array(C), 'VEC4'))))); console.log(`pilot: ${I.length / 3} triangles`);
}
// the pieces of a joined mesh that hang together, of the triangles inside a box: { n, lo, hi, I: corners, T: places in the list }
function pieces(p, lo, hi) {
  const a = p.getAttribute('POSITION'), ix = p.getIndices(), v = [], par = new Map(), key = (i) => { a.getElement(i, v); return v.map((x) => Math.round(x * 2e4)).join(); }, find = (k) => { while (par.get(k) !== k) { par.set(k, par.get(par.get(k))); k = par.get(k); } return k; }, L = [], G = new Map();
  for (let t = 0; t < ix.getCount(); t += 3) { const I = [0, 1, 2].map((q) => ix.getScalar(t + q)); a.getElement(I[0], v); if ([0, 1, 2].some((q) => (q ? v[q] : Math.abs(v[0])) < lo[q] || (q ? v[q] : Math.abs(v[0])) > hi[q])) continue; const K = I.map(key); for (const k of K) if (!par.has(k)) par.set(k, k); par.set(find(K[0]), find(K[1])); par.set(find(K[1]), find(K[2])); L.push([K[0], I, t]); }
  for (const [k, I, t] of L) { const r = find(k); let g = G.get(r); if (!g) G.set(r, g = { n: 0, lo: [9, 9, 9], hi: [-9, -9, -9], I: new Set(), T: [] }); g.n++; g.T.push(t); for (const i of I) { g.I.add(i); a.getElement(i, v); for (let q = 0; q < 3; q++) { g.lo[q] = Math.min(g.lo[q], v[q]); g.hi[q] = Math.max(g.hi[q], v[q]); } } }
  return [...G.values()];
}
const fixed = (doc) => { const n = doc.getRoot().listNodes().find((n) => n.getName() === 'static'), p = n?.getMesh().listPrimitives().find((q) => /^atlas/.test(q.getMaterial().getName())); if (!p) throw new Error('no fixed parts'); return [n, p]; };
// the four pylons under the wings: the team flies without them (the paints of the squadrons will need them)
function pylons(doc) {
  const [, p] = fixed(doc), out = new Set(), ix = p.getIndices(); let k = 0;
  const off = (g) => { for (const t of g.T) out.add(t); return 1; };
  for (const g of pieces(p, [2, -0.5, 0], [4, 0.3, 3.6])) if (g.n > 1500 && g.hi[2] - g.lo[2] > 2.5 && g.hi[0] - g.lo[0] < 0.3) k += off(g);
  // their bomb racks, and the pylon for the tank below the belly with its rack
  let r = 0; for (const g of pieces(p, [2, -0.56, 0.9], [4, -0.15, 2.1])) if (g.n < 320 && !g.T.some((t) => out.has(t))) r += off(g); for (const g of pieces(p, [0, -0.8, -1.6], [0.2, -0.38, 1.3])) r += off(g);
  const I = []; for (let t = 0; t < ix.getCount(); t += 3) if (!out.has(t)) I.push(ix.getScalar(t), ix.getScalar(t + 1), ix.getScalar(t + 2)); p.setIndices(ix.clone().setArray(new Uint32Array(I))); console.log(`pylons: ${k} taken off, ${r} pieces of racks`); if (k !== 4 || r !== 16) throw new Error('four pylons and sixteen pieces expected');
}
// the right fin: the plate in the place of the formation light has lost its picture in the source, not its place in it; the lamps on both fins are
// the red anti-collision lights
function fins(doc) {
  const [n, p] = fixed(doc), at = (k) => p.getAttribute(k), ix = p.getIndices(), c = at('COLOR_0'), plate = pieces(p, [1.2, 1.1, 5], [1.6, 1.95, 5.6]), lamp = pieces(p, [1.66, 2.22, 5.3], [1.74, 2.3, 5.52]), out = new Set(plate.flatMap((g) => g.T));
  if (out.size !== 2 || lamp.length < 2) throw new Error(`fins: ${out.size} triangles of the plate, ${lamp.length} lamps`);
  for (const g of lamp) for (const i of g.I) c.setElement(i, [0.3, 0.012, 0.01, 1].slice(0, c.getElementSize()));
  const mat = n.getMesh().listPrimitives().find((q) => /^rudder/.test(q.getMaterial().getName()))?.getMaterial(), UV = [[1.274, 1.136, 0.644588, 0.675483], [1.542, 1.873, 0.602571, 0.386307], [1.557, 1.908, 0.609986, 0.371477], [1.288, 1.169, 0.652003, 0.663125]], P = [], N = [], U = [], I = [], e = []; if (!mat) throw new Error('no picture for the plate');
  for (let t = 0; t < ix.getCount(); t += 3) for (let k = 0; k < 3; k++) { const i = ix.getScalar(t + k); if (!out.has(t)) { I.push(i); continue; } at('POSITION').getElement(i, e); const w = UV.find((q) => Math.hypot(q[0] - e[0], q[1] - e[1]) < 0.004); P.push(...e); N.push(...at('NORMAL').getElement(i, [])); U.push(w[2], w[3]); }
  p.setIndices(ix.clone().setArray(new Uint32Array(I))); const acc = (x, t) => doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType(t).setArray(x);
  n.getMesh().addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(new Uint32Array([0, 1, 2, 3, 4, 5]), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')).setAttribute('TEXCOORD_0', acc(new Float32Array(U), 'VEC2')));
  console.log(`fins: ${lamp.length} pieces of lamps, ${P.length / 9} triangles painted`);
}
// soot and shade inside the nozzles, darker the deeper: the aircraft of the other players have no shadows of their own
function throats(doc) {
  const [, p] = fixed(doc), a = p.getAttribute('POSITION'), c = p.getAttribute('COLOR_0'), nm = p.getAttribute('NORMAL'), v = [], m = [], q = []; let k = 0;
  for (let i = 0; i < a.getCount(); i++) {
    a.getElement(i, v); const x = Math.abs(v[0]) - 0.52, y = v[1] - 0.065, r = Math.hypot(x, y); if (v[2] < 5.8 || v[2] > 7.45 || r > 0.5) continue;
    nm.getElement(i, m); if (r > 0.4 && x * m[0] * Math.sign(v[0]) + y * m[1] > -0.02) continue;
    c.getElement(i, q); const s = 0.12 + 0.43 * Math.min(1, Math.max(0, (v[2] - 6.1) / 1.25)); c.setElement(i, q.map((w, j) => (j < 3 ? w * s : w))); k++;
  }
  console.log(`throats: ${k} points darkened`); if (k < 300) throw new Error('no throats');
}
// the ejection seat (one grey in the source): black frame, olive cushions, tan belts, the striped handle between the knees. The seat hangs together
// with nothing else, its pieces are told apart by size and place.
function seat(doc) {
  const [n, p] = fixed(doc), a = p.getAttribute('POSITION'), c = p.getAttribute('COLOR_0'), v = [], G = pieces(p, [0, 0.4, -4], [0.32, 1.4, -3]), lin = (h) => [1, 3, 5].map((i) => { const x = parseInt(h.slice(i, i + 2), 16) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }), COL = { frame: lin('#25272a'), side: lin('#2f3234'), cushion: lin('#4a5138'), pack: lin('#5a5a43'), belt: lin('#83795a'), buckle: lin('#a3a6a8') };
  let k = 0; for (const g of G) {
    const wide = g.hi[0] - g.lo[0], high = g.hi[1] - g.lo[1], mid = Math.abs(g.hi[0] + g.lo[0]) / 2, strap = wide < 0.1 && mid < 0.15 && g.hi[2] < -3.1 && g.n < 200; k += g.n;
    const col = wide > 0.4 ? null : strap && high < 0.06 && g.n < 60 ? COL.buckle : strap ? COL.belt : wide < 0.16 && high < 0.12 ? COL.belt : COL.side;
    // the body: headrest with the parachute box on top, back and bottom cushions between the sides
    for (const i of g.I) { a.getElement(i, v); const inner = Math.abs(v[0]) < 0.19, q = col || (v[1] > 1.0 && inner ? COL.pack : inner && (v[2] > -3.56 && v[2] < -3.2 && v[1] > 0.5 || v[2] <= -3.44 && v[1] > 0.49 && v[1] < 0.62) ? COL.cushion : COL.frame); c.setElement(i, [...q, 1].slice(0, c.getElementSize())); }
  }
  // the handle: a loop of 9 cm, yellow and black
  const buf = doc.getRoot().listBuffers()[0], acc = (x, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(x), way = [[-0.045, 0.52, -3.93]], P = [], N = [], C = [], X = []; for (let i = 0; i <= 12; i++) { const w = Math.PI * (1 - i / 12); way.push([Math.cos(w) * 0.045, 0.575 + Math.sin(w) * 0.03, -3.945]); } way.push([0.045, 0.52, -3.93]);
  const L = [], cut = (A, B, m) => { for (let i = 0; i < m; i++) L.push(A.map((x, q) => x + ((B[q] - x) * i) / m)); }; for (let i = 0; i + 1 < way.length; i++) cut(way[i], way[i + 1], i === 0 || i === way.length - 2 ? 5 : 2); L.push(way.at(-1)); const R0 = 0.0075, Y = lin('#e2b11c'), B = lin('#111213');
  for (let i = 0; i < L.length; i++) { const d = [0, 1, 2].map((q) => L[Math.min(L.length - 1, i + 1)][q] - L[Math.max(0, i - 1)][q]), l = Math.hypot(...d), D = d.map((x) => x / l), U = [-D[1], D[0], 0], h = Math.hypot(...U) || 1; for (let q = 0; q < 3; q++) U[q] /= h; const W = [D[1] * U[2] - D[2] * U[1], D[2] * U[0] - D[0] * U[2], D[0] * U[1] - D[1] * U[0]]; for (let j = 0; j < 8; j++) { const w = (j / 8) * 2 * Math.PI, m = [0, 1, 2].map((q) => U[q] * Math.cos(w) + W[q] * Math.sin(w)); N.push(...m); P.push(...m.map((x, q) => L[i][q] + x * R0)); C.push(...(Math.floor(i / 3) % 2 ? B : Y), 1); if (i) { const o = i * 8, j1 = (j + 1) % 8; X.push(o + j - 8, o + j1 - 8, o + j, o + j, o + j1 - 8, o + j1); } } }
  const mat = doc.createMaterial('handle').setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true); n.getMesh().addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(new Uint32Array(X), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')).setAttribute('COLOR_0', acc(new Float32Array(C), 'VEC4')));
  console.log(`seat: ${k} triangles in ${G.length} pieces`); if (G.length < 10) throw new Error('the seat is not what it was');
}
// windscreen and canopy: a material of their own (the source shares it with other parts)
function glass(doc) {
  let k = 0; const m = new Map(); for (const n of doc.getRoot().listNodes()) if (/^CanopyGlas/.test(n.getExtras().obj || '')) for (const q of n.getMesh().listPrimitives()) { const a = q.getMaterial(); if (!m.has(a)) m.set(a, a.clone().setName('canopy_glass')); q.setMaterial(m.get(a)); k += q.getIndices().getCount() / 3; }
  console.log(`canopy glass: ${k} triangles`); if (!k) throw new Error('no canopy glass');
}
export default {
  src: '_dbg/f18/src', acdir: 'F-18C', entry: 'Models/FA-18C_Hornet.xml', args: ['--noatlas', '^(fuselage|wing-stab|rudder)'],
  // the office (a better one: f18_pit.mjs), cones and flares of the lamps, their lit twins; the strips of the formation lights (the jets of the team have
  // none: the plates called …FormationLightNone carry the paint)
  drop: /^(map|rwr|twinmount|Gradar|altimeter|airspeed|AI|aoa_indexer|percentfuel|rpm-\d|fueltank|LandingLight\w*|EJ200-[LR]|HUD_ADDS|aoa-gauge|Beacon\w*|GreenLight\w*|RedLight\w*|pilot|gmeter|vsi)\||\|([blrt]\d(\.\d+)?|[bt][lr]-knob.*|Interior_.*|enter.*|clr.*|\d\.001|ControlStick|Cylinder.*|\w*Light2?On|\w*FormationLightOff)$/,
  fixed: { 'sim/current-view/internal': 0 },
  paint: /^(fuselage|wing-stab|rudder)/, texMax: 4096,
  async edit(doc, { sharp }) {
    const R = doc.getRoot(), anim = R.listNodes().find((n) => n.getName() === 'animated'), px = {};
    for (const t of R.listTextures()) { const n = PAINT.find((k) => t.getName().startsWith(k)); if (!n) continue; const im = await tint(sharp, `${BA}${n}.jpg`); px[n] = await im.clone().raw().toBuffer({ resolveWithObject: true }); t.setName(`f18_${n}`).setImage(new Uint8Array(await im.png().toBuffer())).setMimeType('image/png'); }
    gear(doc); rims(doc);
    glass(doc); await figure(doc, sharp);
    for (const n of anim.listChildren()) {
      const e = n.getExtras(); let fg = e.fg || []; const m = /^(Left|Right)(Stabilizer|Aileron|Rudder)/.exec(e.obj); if (m) fg = MOVES[m[2]](e, m[1] === 'Left' ? 'l' : 'r');
      fg = fg.map((a) => ({ ...a, ...(a.p === 'instrumentation/doors/crew/position-norm' && { p: 'canopy/position-norm' }), ...(a.p === 'gear/tailhook/position-norm' && { f: 62 }) }));
      n.setExtras({ ...e, fg });
    }
    // grey, white and black paint of the small parts: not as extreme as in the source; rails at the wing tips in the colour of the tips
    const seen = new Set(); let tip = null; const wing = px['wing-stab'], yellow = (u, v) => { const x = Math.min(wing.info.width - 1, Math.floor((u - Math.floor(u)) * wing.info.width)), y = Math.min(wing.info.height - 1, Math.floor((v - Math.floor(v)) * wing.info.height)), i = (y * wing.info.width + x) * 3; return wing.data[i] > 180 && wing.data[i + 2] < 90; };
    for (const n of R.listNodes()) if (/OutboardBody$/.test(n.getExtras().obj || '')) for (const q of n.getMesh().listPrimitives()) { const u = q.getAttribute('TEXCOORD_0'), v = []; for (let i = 0; i < u.getCount() && !tip; i++) { u.getElement(i, v); if (yellow(...v) && yellow(v[0] + 0.004, v[1]) && yellow(v[0] - 0.004, v[1])) tip = { uv: [...v], mat: q.getMaterial() }; } }
    if (!tip) throw new Error('no yellow at the wing tip');
    const dark = (x, y) => { const i = (y * wing.info.width + x) * 3; return wing.data[i] < 40 && wing.data[i + 2] > 60; }; let blue = null; for (let y = 60; y < wing.info.height - 60 && !blue; y += 20) for (let x = 60; x < wing.info.width - 60 && !blue; x += 20) { let ok = true; for (let d = -24; d <= 24 && ok; d += 8) for (let e = -24; e <= 24 && ok; e += 8) ok = dark(x + d, y + e); if (ok) blue = [x / wing.info.width, y / wing.info.height]; }
    if (!blue) throw new Error('no blue on the wing');
    for (const n of R.listNodes()) for (const q of n.getMesh()?.listPrimitives() || []) {
      const c = q.getAttribute('COLOR_0'); if (c && !seen.has(c)) { seen.add(c); const v = [], t = c.getComponentType() === 5126 ? 1 : 0; if (/^atlas/.test(q.getMaterial()?.getName() || '')) for (let i = 0; i < c.getCount(); i++) { c.getElement(i, v); const f = (x) => 0.017 + x * 0.72; c.setElement(i, [f(v[0]), f(v[1]), f(v[2]), v[3] ?? 1].slice(0, v.length)); } void t; }
      const lens = /WingPositionLightOff$/.test(n.getExtras().obj || '');
      if (lens || /^(Left|Right)OuterWing_1$/.test(n.getExtras().obj || '')) { const u = q.getAttribute('TEXCOORD_0').clone(), k = c?.clone(); for (let i = 0; i < u.getCount(); i++) { u.setElement(i, lens ? blue : tip.uv); k?.setElement(i, [1, 1, 1, 1].slice(0, k.getElementSize())); } q.setAttribute('TEXCOORD_0', u).setMaterial(tip.mat); if (k) q.setAttribute('COLOR_0', k); }
    }
    seat(doc); pylons(doc); fins(doc); throats(doc);
    console.log('wing tip', tip.uv.map((x) => x.toFixed(3)).join(' '), tip.mat.getName());
  },
  title: 'F/A-18C Hornet (outside model): FlightGear F/A-18C by the FGUK group (StuartC, Mathias Froehlich and contributors); Blue Angels paint by Gary Brown; pilot from the FlightGear F-14 (Alexis Bory, Enrique Laso, Anders Gidenstam, Richard Harrison and contributors, GPL-2.0-or-later)',
  license: 'GPL-2.0, https://github.com/FGMEMBERS/F-18C',
  // the office: a file of its own with a licence of its own.  node tools/gltf/jets/f18_src.mjs && node tools/gltf/pack_jetpit.mjs f18
  pit: {
    entry: '', fixed: {}, eyes: [[0, 1.255, -3.52], [0, 1.12, -3.75], [0, 0.95, -3.62]], bake: ['--split', '0.13', '--fine', '0.045', '--max', '200000'], noBlock: /pilot|glass|canopyglas|mirror/i, sharpTex: /^f18_/, edit: pit,
    title: 'F/A-18C cockpit: parts of the OpenHornet project in real size (OpenHornet \u00a9 2015-2023 by OpenHornet, https://www.OpenHornet.com), lettering of the panels from hornet-vr-trainer (https://github.com/bpdbdc/hornet-vr-trainer), both CC BY-NC-SA 4.0; reduced, painted, completed and made movable for T-Flight',
    license: 'CC-BY-NC-SA-4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/',
  },
};
