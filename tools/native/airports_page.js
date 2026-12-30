// Builds the airports of the browser game one after the other, without a picture, for the native program (tools/native/aptpack.mjs runs this
// page in Chrome: signs, name boards and ground masks are drawn on real canvases).
import * as THREE from 'three';
import { EarthWorld, EARTH_BASE } from '../../sim/world/earth/EarthWorld.js';
import { GeoFrame, tileName } from '../../sim/world/earth/geo.js';
import { TileSet, EarthTile } from '../../sim/world/earth/tiles.js';
import { buildEarthAirports, fieldOffset } from '../../sim/world/earth/airports.js';
import { AirportGen, loadAirportDetails, loadModels } from '../../sim/world/earth/aptgen.js';
import { gseGeo } from '../../sim/world/earth/aptgse.js';
import { loadFGSE } from '../../sim/world/earth/fgse.js';
import { Landmarks } from '../../sim/world/earth/landmarks.js';
import { AirportBuilder } from '../../sim/world/airports.js';
import { createBuildingMaterials } from '../../sim/world/facades.js';
import { LightSet } from '../../sim/world/lights.js';
import { standStarts } from '../../sim/world/stands.js';
import { LAY, LAYNO, H, fnv, text, File, Points, sent, put, canvasOf, png } from './kit_page.js';

const index = await TileSet.index(EARTH_BASE), metas = new Map();
await Promise.all(index.tiles.map(async (n) => metas.set(n, await (await fetch(`${EARTH_BASE}${n}/tile.json`)).json())));
const details = await loadAirportDetails(EARTH_BASE, [...metas.values()]);
await Promise.all([loadModels(), loadFGSE()]);
const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
const renderer = new THREE.WebGLRenderer({ canvas });
const one = () => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); t.needsUpdate = true; return t; };
const tex = Object.fromEntries(['asph', 'asphN', 'conc', 'concN', 'noise'].map((k) => [k, Object.assign(one(), { name: '=' + k })]));
tex.terrain = { diff: Object.assign(one(), { name: '=ground' }), avg: Array(16).fill(new THREE.Color(1, 1, 1)) };
const wait = (t) => new Promise((r) => setTimeout(r, t));

export const list = []; { const seen = new Set(); for (const m of metas.values()) for (const A of m.airports || []) if (!seen.has(A.ident) && (!details.catalog || details.catalog.has(A.ident))) { seen.add(A.ident); list.push(A.ident); } } list.sort();

// One airport on its own map (origin = the airport), its tiles loaded and levelled as in the game.
let bmats = null;
export async function build(id) {
  let A = null; for (const m of metas.values()) A ||= (m.airports || []).find((q) => q.ident === id);
  const geo = new GeoFrame(A.lat, A.lon), world = Object.create(EarthWorld.prototype), near = [];
  for (const a of [-1, 0, 1]) for (const o of [-1, 0, 1]) { const m = metas.get(tileName(Math.floor(A.lat) + a, Math.floor(A.lon) + o)); if (m) near.push(m); }
  Object.assign(world, { isEarth: true, quality: 'high', gfx: {}, skip: new Set(), renderer, root: new THREE.Group(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), aniso: 8, towns: [], lakes: [], roads: null, geo, tex, noiseTex: tex.noise });
  world.tileSet = new TileSet(geo, EARTH_BASE);
  for (const m of near) world.tileSet.tiles.set(m.name, new EarthTile(m, geo, `${EARTH_BASE}${m.name}/`));
  const all = buildEarthAirports(near, geo, details), a = all.find((q) => q.id === id);
  world.airports = all;
  world.aptGen = new AirportGen(world);
  const bb = a._bb || { x0: a.x - a._radius - 300, z0: a.z - a._radius - 300, x1: a.x + a._radius + 300, z1: a.z + a._radius + 300 };
  const tiles = [...world.tileSet.tiles.values()].filter((t) => t.rect.x0 < bb.x1 + 3000 && t.rect.x0 + t.rect.w > bb.x0 - 3000 && t.rect.z0 < bb.z1 + 3000 && t.rect.z0 + t.rect.h > bb.z0 - 3000);
  await Promise.all(tiles.map((t) => t.load(1)));
  for (const t of tiles) world.tileSet.stitchTile(t);
  world.tileSet.flatten(all);
  world.lmk = await Landmarks.load(world, EARTH_BASE); world.aptm = await Landmarks.loadAirports(world, EARTH_BASE);
  for (const t of tiles) { world.lmk.flattenTile(t); world.aptm.flattenTile(t); }
  // runways, lamps beside them, wind socks, towers
  const lights = world.lightSet = new LightSet(); bmats ||= createBuildingMaterials('high');
  const close = (x, z) => ((x - a.x) ** 2 + (z - a.z) ** 2 < (a._radius + 1200) ** 2 ? a : undefined);
  const gen = { surface: (x, z) => { const q = close(x, z); return world.terrainHeight(x, z) - (q ? fieldOffset(q, x, z) : 0); } };
  const B = world.airportBuilder = new AirportBuilder({ gen, quality: 'high', tex, materials: bmats, lights });
  world.airports = [a]; world.root.add(B.build([a])); B.rwUniforms.uRwTone.value.set(0.45, 0.82, 1.5, 0); world._tiltAirports(close); world.airports = all;
  // everything else
  let b = null;
  if (world.aptGen.list.includes(a)) {
    for (let i = 0; i < 200 && !world.aptGen.models; i++) await wait(10);
    world.aptGen._build(a); b = world.aptGen.built.get(a);
  }
  world.root.updateMatrixWorld(true);
  return { A, a, b, world, tiles, B, lights };
}

const flags = (o) => { const m = o.material, g = o.geometry, f = []; const c = g.attributes.color;
  if (m.map) f.push('map'); if (m.emissiveMap) f.push('emissiveMap'); if (m.normalMap) f.push('normalMap'); if (m.vertexColors) f.push(c ? 'color' + c.itemSize : 'color?');
  if (o.isInstancedMesh) f.push(o.instanceColor ? 'manycolor' : 'many'); if (m.side === 2) f.push('double'); if (m.alphaTest > 0) f.push('test'); if (m.transparent) f.push('glass'); if (m.flatShading) f.push('flat'); return f.join(' '); };
export const kind = (o) => `${o.material.isShaderMaterial ? 'shader:' + (o.material.name || o.material.type) : String(o.material.customProgramCacheKey?.() || o.material.type).slice(0, 40)}${o.isPoints ? ' points' : o.isLine ? ' line' : ''} | ${flags(o)}`;

export async function inventory(ids) {
  const K = new Map(), rows = [];
  for (const id of ids) {
    const t0 = performance.now(); let w; try { w = await build(id); } catch (e) { rows.push(`${id} FAILED ${e.stack || e}`); continue; }
    let nv = 0, ni = 0, meshes = 0, many = 0;
    w.world.root.traverse((o) => {
      if (!o.isMesh && !o.isPoints && !o.isLine) return;
      const k = kind(o), e = K.get(k) || { n: 0, points: 0, times: 0, at: new Set(), attr: '', mats: new Set(), tex: new Set() }; K.set(k, e);
      const g = o.geometry, c = g.attributes.position.count; e.n++; e.points += c; e.times += o.isInstancedMesh ? o.instanceMatrix.count : 0; e.at.add(id); e.shared = (e.shared || 0) + (o.userData.shared ? 1 : 0);
      e.attr = Object.entries(g.attributes).map(([n, q]) => `${n}:${q.itemSize}${(q.array || q.data.array).constructor.name[0]}${q.normalized ? 'n' : ''}`).join(',');
      const m = o.material; if (!m.isShaderMaterial) e.mats.add(`${m.color?.getHexString()} r${m.roughness} m${m.metalness} e${m.emissive?.getHexString()}*${m.emissiveIntensity} ${o.castShadow ? 'S' : ''}${o.receiveShadow ? 'R' : ''}`);
      if (m.map) e.tex.add(`${m.map.id} ${m.map.image?.width}x${m.map.image?.height}`);
      nv += c; ni += g.index ? g.index.count : 0; meshes++; many += o.isInstancedMesh ? o.instanceMatrix.count : 0;
    });
    const b = w.b; rows.push(`${id} ${w.A.type} ${meshes} meshes ${nv} points ${ni} indices ${many} copies, mask ${b ? b.mask.image.width + 'x' + b.mask.image.height : '-'}, boxes ${b ? (b.boxes?.length || 0) / 10 : 0}, lamps ${w.lights.count}, ${(performance.now() - t0).toFixed(0)} ms`);
    w.world.root.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); });
  }
  const kinds = [...K].sort((p, q) => q[1].points - p[1].points).map(([k, e]) => `${k}\n    ${e.n} meshes (${e.shared} shared) ${e.points} points ${e.times} copies at ${e.at.size} airports ${e.at.size < 8 ? [...e.at].join(' ') : ''}\n    ${e.attr}\n    ${[...e.mats].slice(0, 12).join(' / ')}${e.mats.size > 12 ? ' … ' + e.mats.size : ''}\n    pictures: ${[...e.tex].slice(0, 6).join(' / ')}${e.tex.size > 6 ? ' … ' + e.tex.size : ''}`);
  return rows.concat('', kinds).join('\n');
}
// ---------------------------------------------------------------------------------------------- files for the native program
// <ID>.fld: chunks (4 letters, number of 32 bit words, words). Places are metres from the airport's reference point, on the airport's own map.
//   HEAD  lat lon elevation (doubles) | mask rectangle x z w h | axis x z, building site, seed | slope along x z of the field, its middle x z (floats)
//   MASK  w h, w*h*4 bytes                                                       ground: grass, pavement, lamp light
//   MESH  kind, picture (-1 none), throws a shadow, points, indices | centre and radius | points | indices (whole numbers of 4 bytes)
//   MANY  kind, paint (hash, 0 none), one by one, throws a shadow (levels), levels, copies | centre and radius | per level: shape (hash), up to (m) | 44 bytes per copy
//   SOCK  places of the wind socks    LAMP / RAMP  lights of the runways / of the rest (14 numbers each)    CREW  people on the aprons
// s_<hash>.shp: SHAP hash, layout, points, indices | centre and radius | points | indices.   <ID>.json: pictures and paints.
const KIND = { 'apt-taxi': 0, 'apt-apron': 1, 'apt-land': 2, 'apt-lines': 3, 'apt-bld': 4, 'apt-signs': 5, 'apt-name': 6, 'apt-fence': 7, 'apt-vdgs': 8, 'apt-jetway': 9, colour: 10, metal: 11, gloss: 12, runway: 13, picture: 14, cut: 15, inst: 20, deco: 21, fg: 22, ac: 23 };
const layOf = (k) => k <= 4 || k === 20 ? 'four' : k <= 9 || k === 14 || k === 15 || k === 22 ? 'tex' : k === 13 ? 'runway' : k === 23 ? 'ac' : 'colour';
const hashes = new WeakMap(), waiting = [];
const later = (name, body) => { waiting.push(put(name, body)); };
const ID = new THREE.Matrix4();
// a shape that is used in many places goes into a file of its own, named after what it holds
function shape(g, kind, o = {}) {
  let known = hashes.get(g); if (!known) hashes.set(g, known = {}); if (known[kind]) return known[kind];
  const lay = layOf(kind), p = new Points(lay); p.add(g, ID, null, o); const ix = new Uint32Array(p.i); let h = fnv(2166136261 ^ kind, p.bytes()); h = fnv(h, new Uint8Array(ix.buffer)) || 1;
  if (!sent.has(h)) { sent.add(h); const f = new File(); f.add('SHAP', new Uint32Array([h, LAYNO[lay], p.n, ix.length]), new Float32Array(p.ball()), p.bytes(), ix); later(`s_${h.toString(16).padStart(8, '0')}.shp`, f.blob()); }
  known[kind] = { h, r: p.ball() }; return known[kind];
}
const uniformsOf = (m) => { const sh = { uniforms: {}, vertexShader: '', fragmentShader: '' }; try { m.onBeforeCompile(sh, renderer); } catch { /* text that is not there */ } return sh.uniforms; };
// colour of the picture under every triangle, for small things that need no picture
let pixels = null;
function baked(g, map) {
  if (!pixels) { const im = map.image, c = canvasOf(im.width, im.height), x = c.getContext('2d', { willReadFrequently: true }); if (map.flipY) { x.translate(0, im.height); x.scale(1, -1); } x.drawImage(im, 0, 0); pixels = x.getImageData(0, 0, im.width, im.height); }
  const q = g.toNonIndexed(), uv = q.attributes.uv, n = uv.count, col = new Float32Array(n * 3), lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  for (let i = 0; i < n; i += 3) { const u = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, v = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3, x = Math.min(pixels.width - 1, Math.max(0, Math.floor(u * pixels.width))), y = Math.min(pixels.height - 1, Math.max(0, Math.floor(v * pixels.height))), k = (y * pixels.width + x) * 4; for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) col[(i + j) * 3 + c] = lin(pixels.data[k + c]); }
  q.setAttribute('color', new THREE.BufferAttribute(col, 3)); return q;
}
const bakedOf = new WeakMap();

export async function pack(id) {
  const t0 = performance.now(), w = await build(id), { A, a, b, world, B, lights } = w, f = new File(), meta = { id, lat: A.lat, lon: A.lon, elev: a.elev, x: a.x, z: a.z, pictures: [], paints: {}, odd: {} };
  const R = b ? b.maskRect : { x: 0, y: 0, z: -1, w: -1 }, O = b ? b.maskOpt : { x: 1, y: 0, z: 0, w: 0 };
  f.add('HEAD', new Float64Array([A.lat, A.lon, a.elev]), new Float32Array([R.x, R.y, R.z, R.w, O.x, O.y, O.z, O.w, a._gx || 0, a._gz || 0, a.x, a.z]));
  if (b && b.mask.image) f.add('MASK', new Uint32Array([b.mask.image.width, b.mask.image.height]), b.mask.image.data);
  // where a flight can begin: runways (names of both ends, middle, heading, length, width, surface) and free parking places
  meta.place = { name: a.name, city: a.city || '', type: a.type || A.type };
  meta.runways = a.runways.map((r, i) => { const q = a._rw?.[i] || r; return [...r.ends, q.cx, q.cz, q.heading, q.length, q.width, r.surface]; });
  const stands = (big) => { try { return standStarts(world, a, big).map((s) => [s.title.replace('Park yeri ', ''), s.pos[0], s.pos[2], s.heading]); } catch (e) { meta.odd['stands ' + e.message] = 1; return []; } };
  meta.stands = stands(false); meta.bigstands = stands(true);
  // ---- things that stand there many times ----
  const done = new Set(), M = new THREE.Matrix4(), box = new THREE.Vector3();
  const many = (kind, list, colours, levels, o = {}) => { // list: 16 numbers per copy; levels: [[shape, up to], …]
    const n = list.length / 16; if (!n) return; const rec = new ArrayBuffer(n * 44), h = new Uint16Array(rec), q = new Float32Array(rec), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let big = 0;
    for (let i = 0; i < n; i++) {
      const e = list.slice(i * 16, i * 16 + 16), k = i * 22; for (let c = 0; c < 3; c++) for (let r = 0; r < 4; r++) h[k + c * 4 + r] = r < 3 ? H(e[c * 4 + r]) : 0;
      q[i * 11 + 6] = e[12]; q[i * 11 + 7] = e[13]; q[i * 11 + 8] = e[14]; for (let c = 0; c < 3; c++) h[k + 18 + c] = H(colours ? colours[i * 3 + c] : 1); h[k + 21] = H(1);
      for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], e[12 + c]); hi[c] = Math.max(hi[c], e[12 + c]); } big = Math.max(big, Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
    }
    const s = levels[0][0].r, c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2), r = Math.hypot(...[0, 1, 2].map((k) => (hi[k] - lo[k]) / 2)) + big * (Math.hypot(s[0], s[1], s[2]) + s[3]);
    const lv = new Uint32Array(levels.length * 2), lf = new Float32Array(lv.buffer); levels.forEach(([sh, d], i) => { lv[i * 2] = sh.h; lf[i * 2 + 1] = d; });
    f.add('MANY', new Uint32Array([kind, o.paint ? fnv(2166136261, text(o.paint)) : 0, o.each ? 1 : 0, o.casts || 0, levels.length, n]), new Float32Array([...c, r]), lv, new Uint8Array(rec));
  };
  const place = (m, i, n) => { const out = []; for (let k = i; k < n; k++) { m.getMatrixAt(k, M); M.premultiply(m.matrixWorld); out.push(...M.elements); } return out; };
  const colours = (m, n) => m.instanceColor ? m.instanceColor.array.slice(0, n * 3) : null, dist = 1e9;
  if (b) {
    b.group.traverse((o) => { if (o.userData.cells) for (const c of o.userData.cells) { done.add(c.a); done.add(c.b); many(KIND.deco, place(c.a, 0, c.a.count), colours(c.a, c.a.count), [[shape(c.a.geometry, 21), c.near], [shape(c.b.geometry, 21), 2600]]); } });
    for (const [key, T] of Object.entries(b.gse?.types || {})) {
      done.add(T.im); const list = [], G = T.im.matrixWorld; for (const m of T.mats) list.push(...M.copy(m).premultiply(G).elements); const g = T.im.geometry, fg = g.userData.fg, col = T.im.instanceColor?.array;
      if (fg) many(KIND.fg, list, null, T.small ? [[shape(g, 22, { white: true }), 400]] : [[shape(g, 22, { white: true }), 250], [shape(gseGeo(key, true), 22, { white: true }), 2600]], { each: true, casts: T.small ? 0 : 1 });
      else { const bake = (q) => { if (!bakedOf.has(q)) bakedOf.set(q, baked(q, T.im.material.map)); return shape(bakedOf.get(q), 21); }; many(KIND.deco, list, col, T.small ? [[bake(g), 400]] : [[bake(g), 250], [bake(gseGeo(key, true)), 2600]], { each: true, casts: T.small ? 0 : 1 }); if (!T.small) meta.odd['own vehicle ' + key] = T.mats.length; }
    }
    for (const m of b.gse?.far || []) done.add(m);
    if (b.gse?.crewMesh) { done.add(b.gse.crewMesh); f.add('CREW', new Float32Array(b.gse.crew.flatMap(([x, z, yaw, mode, ph, walk, vest], i) => { const cp = b.gse.crewMesh.userData.crew.cp; return [x, cp[i * 3 + 1], z, yaw, mode, ph, walk, ...vest]; }))); }
    for (const [key, q] of Object.entries(b.ac || {})) {
      for (const m of q.meshes) done.add(m); const name = q.list[0].m, liv = q.list[0].liv || '', list = [], G = q.meshes[0].matrixWorld; for (const m of q.mats) list.push(...M.copy(m).premultiply(G).elements);
      many(KIND.ac, list, null, q.meshes.map((m, i) => [shape(m.geometry, 23), [170, 900, 14000][i]]), { each: true, casts: 2, paint: name + '|' + liv });
      for (let i = 0; i < 100; i++) { const u = uniformsOf(q.meshes[0].material); if (u.uBase && u.uBaseOn.value && (!liv || u.uLivOn.value)) break; await wait(20); }
      const u = uniformsOf(q.meshes[0].material), P = { model: name, livery: liv, slots: u.uLivN.value, on: u.uLivOn.value, base: u.uBaseOn.value, size: u.uBase.value.image.width, layers: u.uBase.value.image.depth, files: [] };
      for (let i = 1; i <= 7; i++) { const t = u['uL' + i].value; P.files.push(t.name ? decodeURIComponent(new URL(t.image.currentSrc || t.image.src || t.source?.data?.src || t.name, location.href).pathname).replace(/^\/+/, '') : ''); }
      if (P.base) { for (let k = 0; k < P.layers; k++) await png(`${name}_${k}.png`, u.uBase.value, k); }
      meta.paints[name + '|' + liv] = P;
    }
  }
  // ---- meshes of this airport alone: put together by kind and picture ----
  const sets = new Map(), pics = new Map(), socks = [];
  const picture = async (t) => { if (!pics.has(t)) { const q = await png('', t); let n = meta.pictures.findIndex((x) => x.file === q.file); if (n < 0) { n = meta.pictures.length; meta.pictures.push({ ...q, repeat: t.wrapS === THREE.RepeatWrapping ? 1 : 0, plain: t.colorSpace !== THREE.SRGBColorSpace ? 1 : 0 }); } pics.set(t, n); } return pics.get(t); };
  for (const s of B.windsocks) { s.g.traverse((o) => done.add(o)); s.g.getWorldPosition(box); socks.push(box.x, box.y, box.z); }
  const all = []; world.root.traverse((o) => { if ((o.isMesh || o.isPoints) && !done.has(o)) all.push(o); });
  for (const o of all) {
    if (o.isPoints) { const g = o.geometry.attributes, n = g.position.count, d = new Float32Array(n * 14); for (let i = 0; i < n; i++) { box.fromBufferAttribute(g.position, i).applyMatrix4(o.matrixWorld); d.set([box.x, box.y, box.z, g.color.getX(i), g.color.getY(i), g.color.getZ(i), g.aSize.getX(i), g.aPrm.getX(i), g.aPrm.getY(i), g.aPrm.getZ(i), g.aPrm.getW(i), g.aDir.getX(i), g.aDir.getY(i), g.aDir.getZ(i)], i * 14); } f.add('RAMP', d); continue; }
    const mats = Array.isArray(o.material) ? o.material : [o.material], m = mats.find((q) => q.isMeshStandardMaterial) || mats[0], raw = String(m.customProgramCacheKey?.() || ''), key = raw.startsWith('world-') ? raw.slice(6) : '?';
    if (!o.geometry.attributes.position || !m.isMeshStandardMaterial) { meta.odd[`left out ${m.type} ${key}`] = (meta.odd[`left out ${m.type} ${key}`] || 0) + 1; continue; }
    if (o.isInstancedMesh) {
      if (key === 'apt-inst') many(KIND.inst, place(o, 0, o.count), colours(o, o.count), [[shape(o.geometry, 20, { four: 'aRound' }), dist]], { casts: 1 });
      else if (key === 'apt-deco') many(KIND.deco, place(o, 0, o.count), colours(o, o.count), [[shape(o.geometry, 21), dist]], { casts: o.castShadow ? 1 : 0 });
      else meta.odd['many ' + key] = (meta.odd['many ' + key] || 0) + 1; continue;
    }
    let k = KIND[key], pic = -1; const c = m.color, col = [c.r, c.g, c.b];
    if (key === 'runway') { k = 13; pic = await picture(uniformsOf(m).uDesig.value); }
    else if (k === 5 || k === 6 || k === 8) pic = await picture(m.map);
    else if (key === 'apt-deco') k = 10;
    else if (k == null && m.map) { k = m.transparent || m.alphaTest ? 15 : 14; pic = await picture(m.map); }
    else if (k == null) { k = m.metalness > 0.55 && m.roughness > 0.25 ? 11 : m.roughness < 0.25 ? 12 : 10; if (key !== 'plain' && key !== 'gse' && key !== 'gseE') meta.odd['mesh ' + key] = (meta.odd['mesh ' + key] || 0) + 1; }
    const name = `${k}|${pic}|${o.castShadow ? 1 : 0}`; if (!sets.has(name)) sets.set(name, { k, pic, casts: o.castShadow ? 1 : 0, p: new Points(layOf(k)) });
    const q = sets.get(name).p, opt = { four: { 0: 'aP', 1: 'aP', 2: 'aP', 3: 'aL', 4: 'aB' }[k], tex: m.map, white: !m.vertexColors }; q.add(o.geometry, o.matrixWorld, col, opt); if (m.side === THREE.DoubleSide && (k >= 10 && k !== 15)) q.add(o.geometry, o.matrixWorld, col, { ...opt, back: true });
  }
  for (const { k, pic, casts, p } of sets.values()) { const ix = new Uint32Array(p.i); f.add('MESH', new Int32Array([k, pic, casts, p.n, ix.length]), new Float32Array(p.ball()), p.bytes(), ix); }
  if (socks.length) { f.add('SOCK', new Float32Array(socks)); }
  if (lights.count) { const d = new Float32Array(lights.count * 14); for (let i = 0; i < lights.count; i++) d.set([lights.pos[i * 3], lights.pos[i * 3 + 1], lights.pos[i * 3 + 2], lights.col[i * 3], lights.col[i * 3 + 1], lights.col[i * 3 + 2], lights.size[i], ...lights.prm.slice(i * 4, i * 4 + 4), ...lights.dir.slice(i * 3, i * 3 + 3)], i * 14); f.add('LAMP', d); }
  f.add('END ');
  const blob = f.blob(); await put(id + '.fld', blob); await put(id + '.json', JSON.stringify(meta)); await Promise.all(waiting.splice(0));
  world.root.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); });
  return `${id} ${(blob.size / 1e6).toFixed(2)} MB, ${sets.size} meshes, ${meta.pictures.length} pictures, ${Object.keys(meta.paints).length} paints, ${(performance.now() - t0).toFixed(0)} ms${Object.keys(meta.odd).length ? ' ODD ' + JSON.stringify(meta.odd) : ''}`;
}
export async function packs(ids) { const l = []; for (const id of ids) { try { l.push(await pack(id)); } catch (e) { l.push(`${id} FAILED ${e.stack || e}`); } } return l.join('\n'); }
window.apt = { list, build, inventory, packs, put, kind, THREE };
window.ready = true;
