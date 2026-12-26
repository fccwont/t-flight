// Verifies that the finest terrain LOD mesh matches gen.surface() (what groundAt uses).
import * as THREE from 'three';
import { prepareWorld } from '../prepare.js';
import { TerrainLOD } from '../terrain.js';
import { HALF, SIZE } from '../gen.js';
const { gen } = prepareWorld();
const lod = new TerrainLOD(gen, new THREE.MeshBasicMaterial(), new THREE.Group(), 'high');
let maxErr = 0;
for (let k = 0; k < 6; k++) {
  const L = lod.maxLevel, n = 1 << L, size = SIZE / n;
  const ix = Math.floor(n * (0.3 + 0.07 * k)), iz = Math.floor(n * (0.35 + 0.05 * k));
  const m = lod._build(L, ix, iz);
  const pos = m.geometry.attributes.position, idx = m.geometry.index.array, V = lod.N + 1;
  for (let t = 0; t < 2000; t++) {
    const lx = Math.random() * size, lz = Math.random() * size;
    const s = size / lod.N, j = Math.floor(lx / s), i = Math.floor(lz / s), tx = lx / s - j, tz = lz / s - i;
    const h = (jj, ii) => pos.getY(ii * V + jj);
    const a = h(j, i), b = h(j + 1, i), c = h(j, i + 1), d = h(j + 1, i + 1);
    const mesh = tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
    const g = gen.surface(m.position.x + lx, m.position.z + lz);
    maxErr = Math.max(maxErr, Math.abs(mesh - g));
  }
}
// check index triangulation matches (first cell)
const idx = lod.index.array;
console.log('first cell tris', idx.slice(0, 6).join(','), '(expect a,c,b,b,c,d = 0,65,1,1,65,66)');
console.log('max |mesh - groundAt| over 12000 samples:', maxErr.toExponential(2), 'm');
