// Simple models of aircraft (assets/ui/fly/<id>.glb: few parts, nose to -z) and of missiles as files of the native program. Run by fly.mjs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { File, Points, put, png, fnv, sent } from './kit_page.js';
import { mate, compact, indices, coats } from './mate_page.js';
import { paintSkin } from '../../sim/f22/skins.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), root = new URL('../../', import.meta.url).href;
const load = async (path) => { const s = (await loader.loadAsync(root + path)).scene; s.updateMatrixWorld(true); return s; };
const meshes = (s) => { const l = []; s.traverse((o) => { if (o.isMesh && o.visible) l.push(o); }); return l; };
const three = (v) => +v.toFixed(3);

async function inventory(path) {
  const s = await load(path), box = new THREE.Box3().setFromObject(s), l = [`${path} from ${box.min.toArray().map(three)} to ${box.max.toArray().map(three)}`];
  for (const o of meshes(s)) { const m = o.material, g = o.geometry, im = m.map?.image; l.push(`  ${o.name} | ${m.type} ${m.name} | ${Object.keys(g.attributes).join(' ')} | ${(g.index ? g.index.count : g.attributes.position.count)} | colour ${m.color.toArray().map(three)} rough ${three(m.roughness)} metal ${three(m.metalness)} map ${im ? im.width + 'x' + im.height : '-'} ${m.normalMap ? 'N ' : ''}${m.roughnessMap ? 'R ' : ''}${m.emissiveMap ? 'E ' : ''}emissive ${m.emissive.toArray().map(three)} ${m.transparent ? 'TRANSPARENT ' + three(m.opacity) : ''} ${m.alphaTest || ''} side ${m.side} ${o.isSkinnedMesh ? 'SKINNED' : ''} det ${three(o.matrixWorld.determinant())}`); }
  return l.join('\n');
}
// parts = [{ g: geometry, M: its place, m: material }]: one file <id>.fly and what its pictures are
async function write(id, parts, o = {}) {
  const sets = new Map(), pictures = [], looks = [], f = new File(), numbers = new Map();
  for (const { g, M, m } of parts) {
    const clear = m.transparent && m.opacity < 0.95 && !(m.map && m.opacity >= 0.6); // glass, propellers: colours with alpha
    let pic = -1; if (m.map && !clear) { if (!numbers.has(m.map)) { const q = m.map.userData.file ? m.map.userData : await png('', small(m.map, o.most || 1024)); let n = pictures.findIndex((x) => x.file === q.file); if (n < 0) { n = pictures.length; pictures.push({ file: q.file, repeat: m.map.wrapS === THREE.RepeatWrapping ? 1 : 0, plain: 0 }); } numbers.set(m.map, n); } pic = numbers.get(m.map); }
    const metal = Math.min(o.metal ?? 1, m.metalness), rough = Math.max(o.rough ?? 0, m.roughness), key = [pic, three(rough), three(metal), clear].join('|'), kind = clear ? 19 : pic < 0 ? 17 : m.name === 'ship' ? 18 : 16;
    if (!sets.has(key)) sets.set(key, { kind, pic, look: [rough, metal], p: new Points(kind === 16 || kind === 18 ? 'tex' : 'colour') });
    const q = sets.get(key).p, col = m.color.toArray(), opt = { white: !m.vertexColors, ...(clear && { alpha: m.opacity }) }; q.add(g, M, col, opt); if (m.side === THREE.DoubleSide && !clear) q.add(g, M, col, { ...opt, back: true });
  }
  for (const { kind, pic, look, p } of sets.values()) { const ix = new Uint32Array(p.i); f.add('MESH', new Int32Array([kind, pic, 1, p.n, ix.length]), new Float32Array(p.ball()), p.bytes(), ix); looks.push(...look); }
  f.add('LOOK', new Float32Array(looks)); f.add('END ');
  await put(id + '.fly', f.blob()); await put(id + '.json', JSON.stringify({ id, pictures, box: o.box }));
  return `${id}: ${sets.size} parts, ${pictures.length} pictures, ${[...sets.values()].reduce((n, q) => n + q.p.i.length / 3, 0)} triangles`;
}
// a picture that is not larger than needed
function small(t, most) { const im = t.image, k = Math.min(1, most / Math.max(im.width, im.height)); if (k === 1) return t; const c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); const q = t.clone(); q.image = c; return q; }

async function plane(id) { return write(id, meshes(await load(`assets/ui/fly/${id}.glb`)).map((o) => ({ g: o.geometry, M: o.matrixWorld, m: o.material }))); }
// The missile from the side bay of the F-22: turned so that it lies along z with its nose to -z, its middle at 0; bigger = for the longer range.
async function missile(id, size) {
  const s = await load('assets/models/f22.glb'), l = meshes(s).filter((o) => /^Rocket_/.test(o.material.name || '') && new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).x > 0), pts = [], v = new THREE.Vector3();
  for (const o of l) { const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) pts.push(v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).multiplyScalar(6.855).clone()); }
  // its long axis: the two points that are furthest apart lie close to it; then the middle of the front and back ends
  const mid = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length); let axis = new THREE.Vector3(0, 0, 1);
  for (let k = 0; k < 30; k++) { const n = new THREE.Vector3(); for (const p of pts) { v.copy(p).sub(mid); n.addScaledVector(v, v.dot(axis)); } axis = n.normalize(); }
  if (axis.z < 0) axis.negate(); // (nose of the aircraft model = +z)
  const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(axis, new THREE.Vector3(0, 0, -1))), box = new THREE.Box3(); for (const p of pts) box.expandByPoint(v.copy(p).applyMatrix4(turn));
  const c = box.getCenter(new THREE.Vector3()), all = new THREE.Matrix4().makeScale(size, size, size).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)).multiply(turn).multiply(new THREE.Matrix4().makeScale(6.855, 6.855, 6.855)), z = box.getSize(new THREE.Vector3()).multiplyScalar(size);
  return `${await write(id, l.map((o) => ({ g: o.geometry, M: all.clone().multiply(o.matrixWorld), m: o.material })), { most: 1024, metal: 0.25, rough: 0.45 })}, ${z.toArray().map(three)} m`;
}
// The drag chute of the F-117 (black cloth) and of the SR-71 (natural), tied at 0, one metre wide.
async function cloth(id, colour) { return write(id, meshes(await load('assets/models/brakechute.glb')).map((o) => { const m = o.material.clone(); m.color.setRGB(...colour); return { g: o.geometry, M: o.matrixWorld, m }; })); }
// The targets of a training range (sim/f22/bases.js), each one standing at 0 as it is built there; the gun in three parts (ring of sand bags,
// turret, barrels); the concrete under them and the bomb.
const pieces = (o) => { const m = o.material, g = o.geometry; if (!Array.isArray(m)) return [{ g, m }]; return g.groups.map((q) => { const p = g.clone(); p.setIndex([...g.index.array.slice(q.start, q.start + q.count)]); return { g: p, m: m[q.materialIndex] }; }); };
const inside = (list, M) => list.flatMap((o) => pieces(o).map((q) => ({ ...q, M: M.clone().multiply(o.matrixWorld) })));
async function range() {
  const home = document.createElement('base'); home.href = '/'; document.head.prepend(home); // (its pictures are looked for from the root)
  const { createBuildingMaterials } = await import('../../sim/world/facades.js'), { EnemyBases } = await import('../../sim/f22/bases.js');
  const { MeshoptSimplifier } = await import('three/addons/libs/meshopt_simplifier.module.js'); await MeshoptSimplifier.ready;
  // the crates have 13,000 triangles each, seen from a kilometre above
  const lighter = (g, most) => { if (!g.index || g.index.count / 3 <= most) return g; const P = g.attributes.position, v = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) v.set([P.getX(i), P.getY(i), P.getZ(i)], i * 3); const [ix] = MeshoptSimplifier.simplify(new Uint32Array(g.index.array), v, 3, most * 3, 0.2, ['Permissive', 'Prune']), o = g.clone(); o.setIndex(new THREE.BufferAttribute(ix, 1)); return o.toNonIndexed(); };
  const level = () => ({ height: 0 }), b = new EnemyBases({ scene: new THREE.Scene(), combat: {}, world: { bmats: createBuildingMaterials('high'), isEarth: true, rangeSites: [[0, 0]], terrainHeight: () => 0, groundAt: level, setupMaterial() {} } });
  await b.build(); if (!b.crate) throw Error('no crates'); const group = b.bases[0].group; group.updateMatrixWorld(true); const back = (o) => o.matrixWorld.clone().invert(), l = [], done = {};
  await new Promise((r) => setTimeout(r, 1500)); // (the picture of the concrete comes later)
  for (const t of b.targets) {
    const n = (done[t.kind] = (done[t.kind] || 0) + 1); if (n > 1 && !(t.kind === 'hq' && n === 2)) continue; const o = t.group, { turret, cradle } = o.userData, within = (x, y) => { for (let p = x; p; p = p.parent) if (p === y) return true; return false; };
    if (t.kind !== 'aa') { l.push(await write('tg_' + t.kind + (n > 1 ? n : ''), inside(meshes(o), back(o)).map((q) => ({ ...q, g: lighter(q.g, 2000) === q.g ? q.g : lighter(q.g, 300) })), { most: 512 })); continue; }
    l.push(await write('tg_aa', inside(meshes(o).filter((x) => !within(x, turret)), back(o)), { most: 512 }), await write('tg_turret', inside(meshes(turret).filter((x) => !within(x, cradle)), back(turret)), { most: 512 }), await write('tg_barrels', inside(meshes(cradle), back(cradle)), { most: 512 }));
  }
  l.push(await write('tg_apron', inside(group.children.filter((o) => o.isMesh), back(group)), { most: 1024 }));
  const pts = [[0, 1.15], [0.05, 1.12], [0.11, 1.0], [0.165, 0.72], [0.18, 0.35], [0.18, -0.45], [0.15, -0.8], [0.09, -1.05], [0.07, -1.12], [0, -1.12]].map(([r, y]) => new THREE.Vector2(r, y)), olive = new THREE.MeshStandardMaterial({ color: 0x4b5238, roughness: 0.55, metalness: 0.35 }), band = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.5, metalness: 0.2 }), at = (x, y, z, turn = 0) => new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationZ(turn));
  const bomb = [{ g: new THREE.LatheGeometry(pts, 20).rotateX(-Math.PI / 2), M: at(0, 0, 0), m: olive }, { g: new THREE.CylinderGeometry(0.183, 0.183, 0.06, 20, 1, true).rotateX(Math.PI / 2), M: at(0, 0, -0.75), m: band }];
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4; bomb.push({ g: new THREE.BoxGeometry(0.015, 0.3, 0.42), M: at(Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.9, a - Math.PI / 2), m: olive }); }
  l.push(await write('bomb', bomb)); return l.join('\n');
}
// The aircraft carrier (sim/f22/carrier.js): bow to -z, 333 m long, y 0 = the water; cvn.fly + cvn.map (heights from above in cells of half
// a metre: what the wheels roll on and what a wing can hit) + the lamps of its landing aid.
async function carrier() {
  const s = await load('assets/models/carrier_cvn78.glb'), size = new THREE.Box3().setFromObject(s).getSize(new THREE.Vector3()), k = 333 / Math.max(size.x, size.z), turn = new THREE.Matrix4().makeRotationY((size.x > size.z ? Math.PI / 2 : 0) + Math.PI).multiply(new THREE.Matrix4().makeScale(k, k, k));
  const box = new THREE.Box3(), v = new THREE.Vector3(), list = meshes(s); for (const o of list) { const M = turn.clone().multiply(o.matrixWorld), P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(M)); }
  const c = box.getCenter(new THREE.Vector3()), all = new THREE.Matrix4().makeTranslation(-c.x, -box.min.y - 11, -c.z).multiply(turn), sharp = { ship: 2048, deck_side_walks: 1024, ship_interiors: 1024, ship_bridge1: 1024, guns: 1024, 'ship rest': 1024, ship_rest: 1024 };
  box.translate(new THREE.Vector3(-c.x, -box.min.y - 11, -c.z));
  // from above, cell by cell: call(cell number, height, triangle, its weights)
  const above = (cell, call) => {
    const W = Math.ceil((box.max.x - box.min.x) / cell) + 4, D = Math.ceil((box.max.z - box.min.z) / cell) + 4, x0 = box.min.x - cell * 2, z0 = box.min.z - cell * 2, h = new Float32Array(W * D).fill(-100), t = [0, 1, 2].map(() => new THREE.Vector3());
    for (const o of list) {
      const M = all.clone().multiply(o.matrixWorld), P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count;
      for (let i = 0; i + 2 < n; i += 3) {
        const ix = [0, 1, 2].map((j) => (I ? I.getX(i + j) : i + j)); t.forEach((q, j) => q.fromBufferAttribute(P, ix[j]).applyMatrix4(M)); const [a, b, e] = t, area = (b.x - a.x) * (e.z - a.z) - (e.x - a.x) * (b.z - a.z); if (Math.abs(area) < 1e-9) continue;
        const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x, e.x) - x0) / cell)), i1 = Math.min(W - 1, Math.floor((Math.max(a.x, b.x, e.x) - x0) / cell)), j0 = Math.max(0, Math.floor((Math.min(a.z, b.z, e.z) - z0) / cell)), j1 = Math.min(D - 1, Math.floor((Math.max(a.z, b.z, e.z) - z0) / cell));
        for (let j = j0; j <= j1; j++) for (let m = i0; m <= i1; m++) { const x = x0 + (m + 0.5) * cell, z = z0 + (j + 0.5) * cell, u = ((x - a.x) * (e.z - a.z) - (e.x - a.x) * (z - a.z)) / area, w = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area; if (u < -1e-6 || w < -1e-6 || u + w > 1.000001) continue; const y = a.y + (b.y - a.y) * u + (e.y - a.y) * w; if (y > h[j * W + m]) { h[j * W + m] = y; call?.(j * W + m, o, ix, u, w); } }
      }
    }
    return { W, D, x0, z0, h };
  };
  const cell = 0.5, { W, D, x0, z0, h } = above(cell);
  // the picture for the page where the start is chosen: the ship from above, bow up
  const pix = new Map(), pixels = (m) => { if (!pix.has(m)) { const c = document.createElement('canvas'); c.width = c.height = 2048; const g = c.getContext('2d', { willReadFrequently: true }); if (m.map) g.drawImage(m.map.image, 0, 0, 2048, 2048); else { g.fillStyle = '#' + m.color.getHexString(); g.fillRect(0, 0, 2048, 2048); } pix.set(m, g.getImageData(0, 0, 2048, 2048).data); } return pix.get(m); };
  const fine = 0.2; let rgb = null; { const w = Math.ceil((box.max.x - box.min.x) / fine) + 4, d = Math.ceil((box.max.z - box.min.z) / fine) + 4; rgb = new Uint8ClampedArray(w * d * 4); }
  const top = above(fine, (n, o, ix, u, w) => { const T = o.geometry.attributes.uv, d = pixels(o.material), a = 1 - u - w, x = T ? T.getX(ix[0]) * a + T.getX(ix[1]) * u + T.getX(ix[2]) * w : 0, y = T ? T.getY(ix[0]) * a + T.getY(ix[1]) * u + T.getY(ix[2]) * w : 0, k = ((Math.floor((y - Math.floor(y)) * 2047) * 2048) + Math.floor((x - Math.floor(x)) * 2047)) * 4; for (let j = 0; j < 3; j++) rgb[n * 4 + j] = d[k + j]; rgb[n * 4 + 3] = 255; });
  for (let j = 1; j < top.D; j++) for (let i = 1; i < top.W; i++) { const n = j * top.W + i; if (!rgb[n * 4 + 3]) continue; const q = top.h[n], s = Math.max(0.55, Math.min(1.35, 1 + ((q - top.h[n - 1]) + (q - top.h[n - top.W])) * 0.1)) * (q < 15 ? 0.75 : 1); for (let c = 0; c < 3; c++) rgb[n * 4 + c] *= s; }
  { const c = document.createElement('canvas'); c.width = top.W; c.height = top.D; c.getContext('2d').putImageData(new ImageData(rgb, top.W, top.D), 0, 0); await put('cvn_top.png', await new Promise((r) => c.toBlob(r, 'image/png'))); }
  const bins = new Map(); for (const y of h) if (y > 8) { const b = Math.round(y * 5); bins.set(b, (bins.get(b) || 0) + 1); } let best = 0, deck = 19; for (const [b, n] of bins) if (n > best) { best = n; deck = b / 5; } { const l = h.filter((y) => Math.abs(y - deck) < 0.15).sort(); deck = l[l.length >> 1]; }
  const f = new File(); f.add('DECK', new Int32Array([W, D]), new Float32Array([x0, z0, cell, deck]), new Int16Array(Array.from(h, (y) => Math.round(Math.max(-100, y) * 100)))); f.add('END '); await put('cvn.map', f.blob());
  const paint = (m) => { const q = m.clone(); q.metalness = 0; q.roughness = m.name === 'ship' ? 0.88 : m.name === 'radars' ? 0.6 : 0.72; if (q.map) q.map = small(m.map, sharp[m.name] || 512); return q; }, mats = new Map(), of = (m) => { if (!mats.has(m)) mats.set(m, paint(m)); return mats.get(m); };
  const l = [await write('cvn', list.map((o) => ({ g: o.geometry, M: all.clone().multiply(o.matrixWorld), m: of(o.material) })), { most: 2048 }) + `, map ${W} x ${D}, deck ${deck} m, from ${box.min.toArray().map(three)} to ${box.max.toArray().map(three)}`];
  // the lens: its box with the green bars, one lit cell, the red wave-off lamps (the size of sim/f22/carrier.js, facing +z)
  const M = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), plain = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0 }), glow = (r, g, b) => { const m = plain(0); m.color.setRGB(r, g, b); return m; }, dark = plain(0x23272b), black = plain(0x0b0b0b), green = glow(0.6, 6, 1);
  const cells = []; for (let i = 0; i < 12; i++) cells.push({ g: new THREE.PlaneGeometry(0.42, 0.22), M: M(0, -1.45 + i * 0.265, 0.61), m: black }); for (const x of [-1, 1]) for (let i = 0; i < 5; i++) cells.push({ g: new THREE.PlaneGeometry(0.34, 0.16), M: M(x * (0.6 + i * 0.42), 0, 0.61), m: green });
  l.push(await write('cvn_lens', [{ g: new THREE.BoxGeometry(0.6, 3.4, 1.2), M: M(0, 0, 0), m: dark }, { g: new THREE.BoxGeometry(4.9, 0.3, 0.3), M: M(0, 0, 0.4), m: dark }, ...cells]));
  l.push(await write('cvn_ball', [{ g: new THREE.PlaneGeometry(0.42, 0.22), M: M(0, 0, 0), m: plain(0xffffff) }]));
  l.push(await write('cvn_wave', [-1, 1].map((x) => ({ g: new THREE.PlaneGeometry(0.3, 0.9), M: M(x * 0.5, 0, 0.62), m: plain(0xffffff) }))));
  // one metre of arresting wire along x, the shuttle of a catapult, the shield behind it (one metre square, hinged at its front edge)
  l.push(await write('cvn_wire', [{ g: new THREE.CylinderGeometry(0.028, 0.028, 1, 6, 1, true).rotateZ(-Math.PI / 2), M: M(0.5, 0, 0), m: plain(0x1d1d1c) }]));
  l.push(await write('cvn_shuttle', [{ g: new THREE.BoxGeometry(0.42, 0.16, 1.5), M: M(0, 0.08, 0), m: plain(0x54534d) }, { g: new THREE.BoxGeometry(0.2, 0.22, 0.3), M: M(0, 0.2, 0.25), m: plain(0x2b2b29) }]));
  const plate = [{ g: new THREE.BoxGeometry(1, 0.1, 1), M: M(0, 0, 0.5), m: plain(0x4d4c47) }]; for (let i = 0; i < 6; i++) plate.push({ g: new THREE.BoxGeometry(0.012, 0.24, 0.96), M: M(-0.45 + i * 0.18, -0.1, 0.5), m: plain(0x6b675b) }); for (let i = 1; i < 6; i++) plate.push({ g: new THREE.BoxGeometry(0.006, 0.112, 0.98), M: M(-0.5 + i / 6, 0, 0.5), m: plain(0x2c2b28) });
  l.push(await write('cvn_shield', plate));
  return l.join('\n');
}
// The tanker (sim/f22/a400aircraft.js, aar.js): the whole aircraft with its wheels up, a propeller for each way round (hub at 0, turning), one metre of hose, the
// basket (its coupling at 0, open to +z); the probe of the F-22 in its place.
async function tanker() {
  const home = document.createElement('base'); home.href = '/'; document.head.prepend(home);
  const { A400Aircraft } = await import('../../sim/f22/a400aircraft.js'), { probeMesh } = await import('../../sim/f22/aircraft.js'), M = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const still = { pos: [0, 0, 0], q: [0, 0, 0, 1], vel: [0, 0, 0], surf: { elevator: 0, aileron: 0, rudder: 0 }, damage: {}, engineRunning: true, gearState: [], spec: { pilotEye: [0, 0, 0], engines: [-12.7, -6.8, 6.8, 12.7].map((x) => ({ pos: [x, 1, -4] })) } };
  const a = new A400Aircraft({ scene: new THREE.Scene(), renderer: null, world: { setupMaterial() {}, isEarth: true }, fm: still, quality: 'high', ai: true }); await a.load(); a.setCargo(0);
  a.update(0.01, { gearPos: 0, flap: 0, n2: 0, lights: false, night: false, simTime: 0, hose: false, attach: [null, null], bay: false, onGround: false, camDist: 1e9, paused: false });
  for (const p of a.props) p.spin.rotation.z = 0; a.root.updateMatrixWorld(true);
  const seen = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }, under = (o, q) => { for (let p = o; p; p = p.parent) if (p === q) return true; return false; }, all = []; a.body.traverse((o) => { if (o.isMesh && seen(o)) all.push(o); });
  const skins = new Map(), of = (m) => { if (!skins.has(m)) { const q = m.clone(); q.metalness = Math.min(q.metalness, 0.35); q.side = THREE.FrontSide; /* (closed shells; the file calls everything two-sided) */ skins.set(m, q); } return skins.get(m); };
  const list = all.filter((o) => !a.props.some((p) => under(o, p.spin) || o === p.disc)).map((o) => ({ g: o.geometry, M: o.matrixWorld, m: of(o.material) })), l = [await write('tanker', list, { most: 2048 })];
  // spinner as it is, blades only a shade, and the disc they draw: dark towards the hub, a yellow ring for the tips
  const rgb = (r, g, b) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace).toArray(), rings = [[0.1, 0, 20, 22, 24], [0.16, 0.55, 20, 22, 24], [0.5, 0.35, 26, 28, 30], [0.9, 0.25, 30, 32, 34], [0.93, 0.35, 200, 170, 40], [0.985, 0.25, 200, 170, 40], [1, 0, 200, 170, 40]];
  for (const [i, id] of [[0, 'tk_left'], [1, 'tk_right']]) {
    const p = a.props[i], hub = new THREE.Vector3().setFromMatrixPosition(p.spin.matrixWorld), out = [], v = new THREE.Vector3();
    p.spin.traverse((o) => {
      if (!o.isMesh) return; const T = M(-hub.x, -hub.y, -hub.z).multiply(o.matrixWorld), g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, P = g.attributes.position, near = [], far = [];
      for (let k = 0; k < P.count; k += 3) { let r = 0; for (let j = 0; j < 3; j++) { v.fromBufferAttribute(P, k + j).applyMatrix4(T); r = Math.max(r, Math.hypot(v.x, v.y)); } (r > 0.62 ? far : near).push(k, k + 1, k + 2); }
      const part = (ix) => { const q = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) if (g.attributes[n]) q.setAttribute(n, g.attributes[n]); q.setIndex(ix); return q.toNonIndexed(); }, m = o.material.clone(); m.transparent = false; m.opacity = 1; m.metalness = Math.min(m.metalness, 0.35);
      if (near.length) out.push({ g: part(near), M: T, m });
      if (far.length) out.push({ g: part(far), M: T, m: new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.6, metalness: 0.1, transparent: true, opacity: 0.2 }) });
    });
    const n = 48, pos = [], col = [], ix = [], z = v.setFromMatrixPosition(p.disc.matrixWorld).z - hub.z; for (const [r, alpha, ...c] of rings) for (let k = 0; k <= n; k++) { const t = (k / n) * 2 * Math.PI; pos.push(Math.cos(t) * r * 2.68, Math.sin(t) * r * 2.68, z); col.push(...rgb(...c), alpha); }
    for (let j = 0; j + 1 < rings.length; j++) for (let k = 0; k < n; k++) { const q = j * (n + 1) + k; ix.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 2 ? -1 : 0)), 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(ix);
    out.push({ g, M: new THREE.Matrix4(), m: new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, transparent: true, opacity: 0.9, vertexColors: true }) }); l.push(`${await write(id, out, { most: 512 })}, hub ${hub.toArray().map(three)}`);
  }
  const plain = (c, r, t) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: t }), h = a.hoses[0]; l.push(await write('tk_hose', [{ g: h.segs[0].geometry, M: new THREE.Matrix4(), m: h.segs[0].material }]));
  h.drogue.position.set(0, 0, 0); h.drogue.quaternion.identity(); h.drogue.parent.remove(h.drogue); h.drogue.visible = true; h.drogue.updateMatrixWorld(true); l.push(await write('tk_basket', meshes(h.drogue).map((o) => ({ g: o.geometry, M: o.matrixWorld, m: o.material }))));
  const s = probeMesh(null), body = new THREE.Group(); body.add(s); s.position.set(0.72, 0.5, -6.3); s.lookAt(0.66, 0.74, -9.55); body.updateMatrixWorld(true); l.push(await write('probe', meshes(body).map((o) => ({ g: o.geometry, M: o.matrixWorld, m: o.material }))));
  return l.join('\n');
}
// The tug for the pushback (assets/models/tug_towbarless.glb, "Towing Tractor" by Swissport Academy, CC-BY-4.0): what stands still, its four
// wheels and the two clamps of the cradle, each of these with its middle at 0; box = where it sits in the tug (front = +z, the cradle at the back).
async function tug() {
  const { MeshoptSimplifier } = await import('three/addons/libs/meshopt_simplifier.module.js'); await MeshoptSimplifier.ready;
  const s = await load('assets/models/tug_towbarless.glb'), wheels = [], clamps = [], l = [], under = (o, list) => { for (let p = o; p; p = p.parent) if (list.includes(p)) return true; return false; };
  s.traverse((o) => { if (o.isMesh || !o.children.length) return; if (/Wheel/i.test(o.name)) wheels.push(o); else if (/Clamp/i.test(o.name)) clamps.push(o); });
  const thin = (o) => { const most = /Trolley_Wheel/.test(o.material.name) ? 1800 : /Extinguisher/.test(o.parent.name) ? 260 : /Details/.test(o.material.name) ? 5200 : 1e9, g = o.geometry, ix = indices(g), P = g.attributes.position; if (ix.length / 3 <= most) return g; const v = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) v.set([P.getX(i), P.getY(i), P.getZ(i)], i * 3); return compact(g, MeshoptSimplifier.simplify(ix, v, 3, most * 3, 0.08)[0]); };
  const part = (o, T) => { const m = o.material.clone(); if (!/Body|Mechanism/.test(m.name)) m.side = THREE.FrontSide; return { g: thin(o), M: T.clone().multiply(o.matrixWorld), m }; }, still = meshes(s).filter((o) => !under(o, wheels) && !under(o, clamps));
  const all = new THREE.Box3().setFromObject(s), glass = new THREE.Box3(); for (const o of still) if (/Glass/i.test(o.material.name)) glass.expandByObject(o);
  l.push(await write('tug', still.map((o) => part(o, new THREE.Matrix4())), { most: 1024, box: [...all.min.toArray(), ...all.max.toArray()] }), `roof ${glass.min.toArray().map(three)} ${glass.max.toArray().map(three)}`);
  for (const [name, list] of [['tug_w', wheels], ['tug_c', clamps]]) for (const [i, o] of list.entries()) { const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()); l.push(await write(name + i, meshes(o).map((q) => part(q, new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z))), { most: 512, box: [...b.min.toArray(), ...b.max.toArray()] })); }
  return l.join('\n');
}
async function packs(planes) { if (planes[0] === 'tug') return tug(); if (planes[0] === 'mates') { const l = []; for (const id of planes.slice(1)) { try { l.push(await mate(id, { load, meshes, write })); } catch (e) { l.push(`${id} FAILED ${e.stack || e}`); } } return l.join('\n'); } if (planes[0] === 'range') return range(); if (planes[0] === 'tanker') return tanker(); if (planes[0] === 'carrier') return carrier(); if (planes[0] === 'chutes') return [await cloth('chute117', [0.1, 0.1, 0.105]), await cloth('chute71', [0.85, 0.82, 0.74])].join('\n'); const l = []; for (const id of planes) { try { l.push(await plane(id)); } catch (e) { l.push(`${id} FAILED ${e.stack || e}`); } } try { l.push(await missile('missile', 1), await missile('missile2', 1.22)); } catch (e) { l.push(`missile FAILED ${e.stack || e}`); } return l.join('\n'); }
// An aircraft for the page where it is chosen (native/data/show): every material apart, with its maps for roughness, metal and bumps; glass last.
// LOOK, nine numbers a part: pictures for colour, roughness + metal, bumps (-1 = none); roughness, metal, opacity, edge of the cut-outs, seen from both sides, height of the bumps
async function photo(t, cut) { const im = t.image, c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d', { willReadFrequently: true }); if (t.flipY) { g.translate(0, c.height); g.scale(1, -1); } g.drawImage(im, 0, 0); const h = fnv(2166136261 ^ c.width, new Uint8Array(g.getImageData(0, 0, c.width, c.height).data.buffer)).toString(16).padStart(8, '0'), name = `s_${h}.${cut ? 'png' : 'jpg'}`; if (!sent.has(name)) { sent.add(name); await put(name, await new Promise((r) => c.toBlob(r, cut ? 'image/png' : 'image/jpeg', 0.9))); } return name; }
// SKIN, two numbers a part, only for the aircraft whose paints lie over the skin (sim/f22/skins.js): 0, 1 = skin, 2 = lettering; how light the skin is
const SKINNED = ['f22', 'f117', 'sr71', 'a400', 'c17'];
const skinof = (m) => { const k = String(m.customProgramCacheKey?.() || ''), n = k.endsWith('|skin') ? 1 : k.endsWith('|skinmarks') ? 2 : 0; if (!n) return [0, 0]; const sh = { uniforms: {}, vertexShader: '', fragmentShader: '' }; m.onBeforeCompile(sh); return [n, sh.uniforms.uSkL.value]; };
async function show(id, most) {
  const s = await load(`assets/ui/show/${id}.glb`), skinned = SKINNED.includes(id); if (skinned) paintSkin(s, id, 'default');
  const box = new THREE.Box3().setFromObject(s), sets = new Map(), pictures = [], numbers = new Map(), f = new File(), looks = [];
  const pic = async (t, plain, cut) => { if (!t) return -1; const k = t.source.uuid + plain + cut; if (!numbers.has(k)) { const file = await photo(small(t, most), cut); let n = pictures.findIndex((x) => x.file === file && x.plain === plain); if (n < 0) { n = pictures.length; pictures.push({ file, plain }); } numbers.set(k, n); } return numbers.get(k); };
  for (const o of meshes(s)) {
    const m = o.material, clear = m.transparent ? m.opacity : 1, look = [await pic(m.map, 0, m.alphaTest > 0 || m.transparent), await pic(m.roughnessMap || m.metalnessMap, 1, false), await pic(m.normalMap, 1, false), m.roughness, m.metalness, clear, m.alphaTest || 0, m.side === THREE.DoubleSide ? 1 : 0, m.normalMap ? m.normalScale.x : 1], skin = skinned ? skinof(m) : [0, 0], key = [...look, ...skin].map(three).join('|');
    if (!sets.has(key)) sets.set(key, { look, skin, p: new Points('tex') }); sets.get(key).p.add(o.geometry, o.matrixWorld, m.color.toArray(), { white: !m.vertexColors, tex: m.map });
  }
  const list = [...sets.values()].sort((a, b) => b.look[5] - a.look[5]); f.add('BOX ', new Float32Array([...box.min.toArray(), ...box.max.toArray()]));
  for (const { look, p } of list) { const ix = new Uint32Array(p.i); f.add('MESH', new Int32Array([16, look[0], 1, p.n, ix.length]), new Float32Array(p.ball()), p.bytes(), ix); looks.push(...look); }
  f.add('LOOK', new Float32Array(looks)); if (skinned) f.add('SKIN', new Float32Array(list.flatMap((q) => q.skin))); f.add('END '); await put(id + '.show', f.blob()); await put(id + '.json', JSON.stringify({ id, pictures }));
  const im = new Image(); im.src = `${root}assets/ui/cards/${id}.webp`; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); await put(`card_${id}.png`, await new Promise((r) => c.toBlob(r, 'image/png')));
  return `${id}: ${list.length} parts, ${pictures.length} pictures, ${list.reduce((n, q) => n + q.p.i.length / 3, 0)} triangles`;
}
async function shows(ids, most = 1024) { const l = []; for (const id of ids) { try { l.push(await show(id, most)); } catch (e) { l.push(`${id} FAILED ${e.stack || e}`); } } return l.join('\n'); }
window.fly = { packs, shows, coats: (id, paints) => coats(id, paints, { load, meshes }),  inventory, load, meshes, THREE, File, Points, put, png };
window.ready = true;
