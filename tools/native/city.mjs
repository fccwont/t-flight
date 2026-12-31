// City parts that the browser game works out for a map tile, done once for the native program: bridges, large buildings with their real
// outline, mosques, towers, piers; which houses and roads are left out because an airport or a landmark stands there.
//   node tools/native/city.mjs [N40E028,N41E028…]     -> native/data/earth/<tile>.kit.gz and shapes.kit.gz (native/src/city.rpp reads them)
// Run tools/native/earth.mjs first (it levels the ground these parts stand on). Everything in a file (gzip) is little endian, 4 bytes per word:
//   'KIT1'; houses n, a bit per house (1 = left out); lines n, a bit per line; rings n, each: what for, points, shares of the tile (f64 u, v);
//   parts n, each: kind, f64 u, f64 v (place in shares of the tile), y, sphere x y z r, vertices, words per vertex, indices, vertices…, indices…
import './browserless.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
const THREE = await import('three');
const { GeoFrame, parseTile, tileName } = await import('../../sim/world/earth/geo.js');
const { TileSet, EarthTile } = await import('../../sim/world/earth/tiles.js');
const { buildEarthAirports } = await import('../../sim/world/earth/airports.js');
const { loadAirportDetails, AirportGen } = await import('../../sim/world/earth/aptgen.js');
const { Landmarks } = await import('../../sim/world/earth/landmarks.js');
const { EarthOsm, parseOsm, onSlope, RC } = await import('../../sim/world/earth/osm.js');
const { Moles } = await import('../../sim/world/earth/moles.js');
const { pathToFileURL } = await import('node:url');
const BASE = pathToFileURL('scenery/earth/').href, OUT = 'native/data/earth';
export const KIND = { surface: 0, slab: 1, tower: 2, cable: 3, outline: 4, minaret: 5, dome: 6, sight: 7, mole: 8, lamp: 9, shapeMinaret: 20, shapeDome: 21 };

const index = await TileSet.index(BASE), metas = new Map(index.tiles.map((n) => [n, JSON.parse(fs.readFileSync(`scenery/earth/${n}/tile.json`, 'utf8'))]));
const want = process.argv[2] ? process.argv[2].split(',') : index.tiles, details = await loadAirportDetails(BASE, [...metas.values()]);

// ---- a file ----
class Words {
  constructor() { this.l = []; }
  i(...v) { this.l.push(Buffer.from(new Int32Array(v).buffer)); }
  f(...v) { this.l.push(Buffer.from(new Float32Array(v).buffer)); }
  d(...v) { this.l.push(Buffer.from(new Float64Array(v).buffer)); }
  raw(a) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); this.l.push(b); if (b.length % 4) this.l.push(Buffer.alloc(4 - b.length % 4)); }
  done() { return Buffer.concat(this.l); }
}
const small = (v) => Math.max(-127, Math.min(127, Math.round(v * 127))) & 255, byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
// attributes side by side: 'p3' = three numbers of position, 'n' = normal in one word, 'c' = colour in one word
function woven(g, plan) {
  const A = g.attributes, n = A.position.count, cols = plan.map(([name, how]) => ({ a: A[name]?.array, how })), k = cols.reduce((s, c) => s + (c.how === 'n' || c.how === 'c' ? 1 : +c.how), 0);
  const o = new ArrayBuffer(n * k * 4), F = new Float32Array(o), U = new Uint32Array(o);
  for (let v = 0, at = 0; v < n; v++) for (const { a, how } of cols) {
    if (how === 'n') U[at++] = (small(a[v * 3]) | small(a[v * 3 + 1]) << 8 | small(a[v * 3 + 2]) << 16) >>> 0;
    else if (how === 'c') U[at++] = (byte(a[v * 3]) | byte(a[v * 3 + 1]) << 8 | byte(a[v * 3 + 2]) << 16 | 255 << 24) >>> 0;
    else for (let j = 0; j < +how; j++) F[at++] = a[v * +how + j];
  }
  return { n, k, data: U };
}
const PLAN = { [KIND.surface]: [['position', 3], ['aR', 4], ['aS', 2]], [KIND.slab]: [['position', 3], ['normal', 'n']], [KIND.tower]: [['position', 3], ['normal', 'n'], ['color', 'c']], [KIND.sight]: [['position', 3], ['normal', 'n'], ['color', 'c']],
  [KIND.cable]: [['position', 3]], [KIND.outline]: [['position', 3], ['normal', 'n'], ['aFac', 4], ['aCol', 4]], [KIND.mole]: [['position', 3], ['normal', 'n'], ['aM', 3]], [KIND.lamp]: [['position', 3], ['color', 3], ['aSize', 1], ['aPrm', 4], ['aDir', 3]],
  [KIND.shapeMinaret]: [['position', 3], ['normal', 'n'], ['color', 'c']], [KIND.shapeDome]: [['position', 3], ['normal', 'n']] };
function part(w, kind, t, at, g, more = 0) {
  g.computeBoundingSphere(); const s = g.boundingSphere, v = woven(g, PLAN[kind]), ix = g.index ? g.index.array : new Uint32Array(0);
  w.i(kind); w.d((at[0] - t.rect.x0) / t.rect.w, (at[2] - t.rect.z0) / t.rect.h); w.f(at[1], s.center.x, s.center.y, s.center.z, s.radius + more); w.i(v.n, v.k, ix.length); w.raw(v.data); w.raw(Uint32Array.from(ix));
}

{ // shapes that are used many times
  const g = Object.create(EarthOsm.prototype), w = new Words(); void g;
  const t = { rect: { x0: 0, z0: 0, w: 1, h: 1 } }, src = fs.readFileSync('sim/world/earth/osm.js', 'utf8'), body = src.slice(src.indexOf('function minaretGeometry()'), src.indexOf('// ------------------------------------------------------------------ scenery manager'));
  const minaret = new Function('THREE', body + '; return minaretGeometry();')(THREE), dome = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  w.raw(Buffer.from('KIT1')); w.i(0, 0, 0, 2); part(w, KIND.shapeMinaret, t, [0, 0, 0], minaret); part(w, KIND.shapeDome, t, [0, 0, 0], dome);
  fs.writeFileSync(`${OUT}/shapes.kit.gz`, zlib.gzipSync(w.done(), { level: 9 }));
}

const t0 = Date.now(); let bytes = 0;
for (const name of want) {
  const m = metas.get(name); if (!m.osm) { console.log(name, 'no city data'); continue; }
  const { lat, lon } = parseTile(name), geo = new GeoFrame(lat + 0.5, lon + 0.5), t = new EarthTile(m, geo, `${BASE}${name}/`); await t.load();
  // the ground as the native program has it
  if (fs.existsSync(`${OUT}/${name}.fix`)) {
    const b = fs.readFileSync(`${OUT}/${name}.fix`); let p = 0; const i32 = () => { p += 4; return b.readInt32LE(p - 4); };
    for (let k = 0; k < 2; k++) for (let n = i32(); n > 0; n--) { const s = i32(), c = i32(); if (k === 0) { t.h.set(new Float32Array(b.buffer.slice(b.byteOffset + p, b.byteOffset + p + c * 4)), s); p += c * 4; } else { t.water.set(b.subarray(p, p + c), s); p += c; } }
  }
  const around = []; for (const a of [-1, 0, 1]) for (const o of [-1, 0, 1]) { const q = metas.get(tileName(lat + a, lon + o)); if (q) around.push(q); }
  const world = { geo, q: 'high', gfx: {}, terrainHeight: (x, z) => t.heightAt(x, z), tileSet: { tileAt: () => t, flatten() {} }, airports: buildEarthAirports(around, geo, details) };
  const ag = world.aptGen = Object.create(AirportGen.prototype); ag.w = world; ag.list = world.airports.filter((a) => a._det || a._xp); for (const a of ag.list) ag._boundary(a);
  world.lmk = await Landmarks.load(world, BASE); world.aptm = await Landmarks.loadAirports(world, BASE);
  const E = Object.create(EarthOsm.prototype), mark = (k) => ({ mark: k });
  Object.assign(E, { world, q: 'high', deckMat: mark(KIND.slab), stoneMat: mark(KIND.tower), roadMat: mark(KIND.surface), cableMat: mark(KIND.cable), polyMat: mark(KIND.outline), domeMat: mark(KIND.dome), tiles: new Map(), minaretG: null, domeG: null });
  const e = { tile: t, data: parseOsm(zlib.gunzipSync(fs.readFileSync(`scenery/earth/${name}/${m.osm.file}`))), roads: new Map(), blds: new Map(), static: null }, d = e.data, r = t.rect, mx = r.w / 65536, mz = r.h / 65536;
  E._index(e);
  const w = new Words(), parts = new Words(), rings = new Words(); let np = 0, nr = 0; w.raw(Buffer.from('KIT1'));
  const count = {}, add = (kind, at, g, more) => { part(parts, kind, t, at, g, more); np++; count[kind] = (count[kind] || 0) + 1; };

  // ---- which houses stay away; domes, outlines ----
  const nb = d.bld.n, rec = d.bld.rec, dv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength), out = new Uint8Array(Math.ceil(nb / 8)), cells = new Map(), cell = (k) => { let c = cells.get(k); if (!c) cells.set(k, (c = { domes: [], polys: [], pois: [] })); return c; };
  const lm = world.lmk.items, am = [...world.aptm.apt.values()];
  for (let k = 0; k < 4096; k++) {
    const cx = r.x0 + (k % 64 + 0.5) * e.bw, cz = r.z0 + ((k >> 6) + 0.5) * e.bh, reach = Math.hypot(e.bw, e.bh) / 2 + 20, S = Math.max(e.bw, e.bh) + 20, apt = ag.near(cx - S / 2, cz - S / 2, S), oy = Math.max(0, t.heightAt(cx, cz));
    const L = lm.some((q) => Math.hypot(q.x - cx, q.z - cz) < q.R + reach) ? world.lmk : null, M = am.some((q) => Math.hypot(q.it.x - cx, q.it.z - cz) < q.it.R + 60 + reach) ? world.aptm : null;
    for (let i = d.bld.off[k]; i < d.bld.off[k + 1]; i++) {
      const o = i * 12, u = dv.getUint16(o, true), v = dv.getUint16(o + 2, true), bw = dv.getUint16(o + 4, true) / 10, bd = dv.getUint16(o + 6, true) / 10, ang = rec[o + 8] / 256 * Math.PI, hb = rec[o + 9], f1 = rec[o + 10], f2 = rec[o + 11], x = r.x0 + u * mx, z = r.z0 + v * mz;
      if (e.pyl.has(i) || (apt.length && ag.inside(x, z, apt)) || (L && L.cleared(x, z)) || (M && M.inApt(x, z, bw, bd, ang))) { out[i >> 3] |= 1 << (i & 7); continue; }
      const h0 = hb <= 200 ? hb / 2 : 100 + (hb - 200) * 4, kind = (f2 >> 3) & 7, roof = f1 & 3; let wall = f2 & 128 ? -1 : f2 & 7, h = h0; const sd = (u * 7919 + v * 104729) % 1000;
      if (h > 60 && wall < 5) wall = h > 100 && sd % 10 < 6 ? 5 : sd & 1 ? 4 : 0;
      if (kind !== 2 && ((h > 90 && bw * bd > 5500) || (h > 45 && bw * bd > 9000))) h = 18; // (the slim tower on it: city.rpp)
      if ((f1 >> 5) & 1 && d.polys.has(i)) { cell(k).polys.push({ ring: d.polys.get(i), h, wall, kind, roof }); continue; }
      if (roof === 3) {
        const W = Math.max(bw, bd), D = Math.min(bw, bd), a = bw < bd ? ang + Math.PI / 2 : ang, ca = Math.cos(a), sa = Math.sin(a), ex = ca * W / 2, ez = -sa * W / 2, fx = sa * D / 2, fz = ca * D / 2;
        const gr = [t.heightAt(x, z), t.heightAt(x + ex + fx, z + ez + fz), t.heightAt(x - ex + fx, z - ez + fz), t.heightAt(x + ex - fx, z + ez - fz), t.heightAt(x - ex - fx, z - ez - fz)], y = Math.min(...gr);
        if (y < -1) continue; h = onSlope(h, Math.max(y, 0.3), Math.max(...gr));
        cell(k).domes.push([x - cx, Math.max(y, 0.3) - oy + h, z - cz, D * 0.42, kind === 3 ? 0.9 : 0.35, wall < 0]);
      }
    }
  }
  for (const [k, l] of e.poiCells) cell(k).pois.push(...l);
  for (const [k, c] of cells) {
    const cx = r.x0 + (k % 64 + 0.5) * e.bw, cz = r.z0 + ((k >> 6) + 0.5) * e.bh, o = [cx, Math.max(0, t.heightAt(cx, cz)), cz];
    if (c.polys.length) { const q = E._polyMesh(t, c.polys, o); if (q) add(KIND.outline, o, q.geometry); }
    if (!c.domes.length && !c.pois.length) continue;
    const g = new THREE.Group(), unit = new THREE.BufferGeometry(); unit.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3)); E.minaretG = unit; E.domeG = unit;
    E._landmarks(t, g, c.domes, c.pois, o);
    for (const q of g.children) {
      if (!q.isInstancedMesh) { add(KIND.sight, o, q.geometry); continue; }
      // instances: a matrix of 16 numbers for each
      const kind = q.material === E.domeMat ? KIND.dome : KIND.minaret, A = q.instanceMatrix.array.slice(0, q.count * 16); let R = 0, hi = -1e9, lo = 1e9;
      for (let i = 0; i < q.count; i++) { const a = i * 16; R = Math.max(R, Math.hypot(A[a + 12], A[a + 14]) + A[a]); hi = Math.max(hi, A[a + 13] + A[a + 5]); lo = Math.min(lo, A[a + 13]); }
      parts.i(kind); parts.d((o[0] - r.x0) / r.w, (o[2] - r.z0) / r.h); parts.f(o[1], 0, (hi + lo) / 2, 0, R + (hi - lo) / 2); parts.i(q.count, 16, 0); parts.raw(A); np++; count[kind] = (count[kind] || 0) + 1;
    }
  }

  // ---- roads that stay away; bridges, sorted into squares, the long ones together (their towers carry all lanes) ----
  const nl = d.lines.length, gone = new Uint8Array(Math.ceil(nl / 8)), groups = new Map();
  d.lines.forEach((l, i) => {
    const air = (l.c === RC.service || l.c === RC.track) && ag.inside(...E._w(t, l.uv[0], l.uv[1]));
    if (l.c === RC.taxiway || air || l.flags & 1) gone[i >> 3] |= 1 << (i & 7);
    if (l.c === RC.taxiway || air || !(l.flags & 1)) return;
    const k = E._path(t, l).len > 900 ? 'long' : Math.min(15, l.uv[1] >> 12) * 16 + Math.min(15, l.uv[0] >> 12); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l);
  });
  for (const list of groups.values()) {
    const g = new THREE.Group(); E._bridges({ ...e, bridges: list, static: g });
    for (const q of g.children) {
      // the slab goes with the towers: their program has a colour per corner, one with a single colour is not in the recording
      if (!q.isPoints && q.material.mark === KIND.slab) q.geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array(q.geometry.attributes.position.count).fill([0.254, 0.254, 0.238]).flat(), 3));
      add(q.isPoints ? KIND.lamp : q.material.mark === KIND.slab ? KIND.tower : q.material.mark, [q.position.x, q.position.y, q.position.z], q.geometry, 5);
    }
  }
  // ---- piers and breakwaters ----
  const ML = Object.create(Moles.prototype); ML.osm = E; ML.mat = mark(KIND.mole); ML.index(e);
  for (const c of e.mol.values()) { const q = ML.build(e, c); if (q.geometry.attributes.position.count) add(KIND.mole, [q.position.x, q.position.y, q.position.z], q.geometry); }

  // ---- outlines where no trees grow (1) and no roads run (2); circles around airports without trees (4): centre, radius in metres ----
  const ring = (what, R) => { if (R.length < 3 || !R.some(([x, z]) => x > r.x0 - 50 && x < r.x0 + r.w + 50 && z > r.z0 - 50 && z < r.z0 + r.h + 50)) return; rings.i(what, R.length); for (const [x, z] of R) rings.d((x - r.x0) / r.w, (z - r.z0) / r.h); nr++; };
  for (const a of ag.list) for (const R of a._bnd) ring(1, R);
  for (const a of world.airports) if (a.x + a._radius > r.x0 && a.x - a._radius < r.x0 + r.w && a.z + a._radius > r.z0 && a.z - a._radius < r.z0 + r.h) { rings.i(4, 2); rings.d((a.x - r.x0) / r.w, (a.z - r.z0) / r.h, a._radius + 120, 0); nr++; }
  for (const q of lm) { ring(q.d.noRoads ? 3 : 1, q.pad && !q.d.noRoads ? q.pad : q.ring); if (q.pad && q.d.noRoads) ring(1, q.pad); }

  w.i(nb); w.raw(out); w.i(nl); w.raw(gone); w.i(nr); w.l.push(rings.done()); w.i(np); w.l.push(parts.done());
  const b = zlib.gzipSync(w.done(), { level: 9 }); fs.writeFileSync(`${OUT}/${name}.kit.gz`, b); bytes += b.length;
  let away = 0; for (const v of out) for (let k = v; k; k &= k - 1) away++;
  console.log(name, nb, 'houses,', away, 'left out,', d.lines.filter((l) => l.flags & 1).length, 'bridges,', nr, 'outlines, parts', JSON.stringify(count), (b.length / 1e6).toFixed(2), 'MB,', ((Date.now() - t0) / 1000).toFixed(0), 's');
}
console.log(want.length, 'tiles', (bytes / 1e6).toFixed(1), 'MB');
