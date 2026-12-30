// Native terrain (earth.rpp, ground.rpp) against the browser game's own code: heights, water, land cover and the points of 25 pieces.
//   node native/test/ground.mjs [tile, default N40E028] [lat lon of the map's origin]
import '../../tools/native/browserless.mjs';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { build } from './tool.mjs';
const THREE = await import('three'), { GeoFrame, parseTile } = await import('../../sim/world/earth/geo.js'), { TileSet, EarthTile } = await import('../../sim/world/earth/tiles.js');
const { EarthTerrainLOD } = await import('../../sim/world/earth/terrain.js'), { buildEarthAirports } = await import('../../sim/world/earth/airports.js'), { loadAirportDetails } = await import('../../sim/world/earth/aptgen.js'), { Landmarks } = await import('../../sim/world/earth/landmarks.js');
const name = process.argv[2] || 'N40E028', lat0 = +(process.argv[3] || 41), lon0 = +(process.argv[4] || 28.75), { lat, lon } = parseTile(name), BASE = pathToFileURL('scenery/earth/').href;
const B = 'native/test/build/ground' + process.pid, exe = build('groundcheck'); fs.mkdirSync(B, { recursive: true });
process.stdout.write(execFileSync(exe, ['scenery/earth', 'native/data/earth', `${B}/out.bin`, lat0, lon0, lat, lon].map(String), { encoding: 'utf8' }));
const out = fs.readFileSync(`${B}/out.bin`); fs.rmSync(B, { recursive: true }); let at = 0;
const take = (T, n) => { const b = out.buffer.slice(out.byteOffset + at, out.byteOffset + at + n * T.BYTES_PER_ELEMENT); at += n * T.BYTES_PER_ELEMENT; return new T(b); };
// the original
const geo = new GeoFrame(lat0, lon0), set = new TileSet(geo, BASE), meta = JSON.parse(fs.readFileSync(`scenery/earth/${name}/tile.json`, 'utf8')), t = new EarthTile(meta, geo, `${BASE}${name}/`); await t.load(); set.tiles.set(name, t);
set.flatten(buildEarthAirports([meta], geo, await loadAirportDetails(BASE, [meta])));
for (const L of [await Landmarks.load({ geo, tileSet: set }, BASE), await Landmarks.loadAirports({ geo, tileSet: set }, BASE)]) L.flattenTile(t);
const GN = t.GN, LN = t.LN, say = (what, a, b, skip = () => false) => { let n = 0, d = 0; for (let k = 0; k < a.length; k++) if (a[k] !== b[k] && !skip(k)) { n++; d = Math.max(d, Math.abs(a[k] - b[k])); } console.log(what.padEnd(34), n ? `${n} of ${a.length} different, at most ${d.toPrecision(3)}` : `all ${a.length} the same`); return n; };
const edge = (k) => { const i = Math.floor(k / GN), j = k % GN; return i === 0 || j === 0 || i === GN - 1 || j === GN - 1; }; // (the edges are the mean with the neighbour)
const mine = take(Float32Array, GN * GN); say('heights (without the edges)', t.h, mine, edge); for (let k = 0; k < mine.length; k++) if (edge(k)) t.h[k] = mine[k]; t.buildPyramid(5); say('water', t.water, take(Uint8Array, LN * LN)); say('land cover', t.landTex.image.data, take(Uint8Array, LN * LN * 4));
say('height queries', Float64Array.from({ length: 10000 }, (_, i) => t.heightAt(t.rect.x0 + t.rect.w * ((i * 7919) % 10007) / 10007, t.rect.z0 + t.rect.h * ((i * 104729) % 10009) / 10009)), take(Float64Array, 10000));
const lod = new EarthTerrainLOD([t], new THREE.Group(), 'medium', { auto: 'igpu' }, () => new THREE.MeshBasicMaterial()), P = 129 * 129 + 4 * 129, sum = { pos: [[], []], nrm: [[], []], sea: [[], []], err: [[], []] };
for (let L = 0; L < 5; L++) for (let k = 0; k < 5; k++) {
  const m = lod._build({ t, L, ix: (k * 5 + 3) % (1 << L), iz: (k * 3 + 1) % (1 << L) }), g = m.geometry.attributes;
  for (const [n, a, T, c] of [['pos', g.position.array, Float32Array, 3], ['nrm', g.normal.array, Int8Array, 3], ['sea', g.aSea.array, Uint8Array, 1]]) { const b = take(T, P * c); for (let i = 0; i < a.length; i++) { sum[n][0].push(a[i]); sum[n][1].push(b[i]); } }
  const e = take(Float64Array, 2); sum.err[0].push(m.userData.err[1], m.userData.err[2]); sum.err[1].push(e[0], e[1]);
}
say('points of 25 pieces', ...sum.pos); say('their normals', ...sum.nrm); say('by the sea', ...sum.sea); say('error of the coarser triangles', ...sum.err);
