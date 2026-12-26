// Land-cover classification (forest / urban / farmland / dryness) on a coarse global grid, plus global
// height & normal textures. The same data is used by the terrain shader, tree placement and the map.
import * as THREE from 'three';
import { HALF, SIZE, NC, COARSE } from './gen.js';
import { Simplex, smooth, clamp, mix, sampleTile } from './noise.js';
import { FieldMap } from './fields.js';

export const LC_N = 512;

export class Landcover {
  constructor(gen, towns, airports, lakes, noiseData, noiseSize) {
    this.gen = gen;
    this.noise = noiseData;
    this.noiseSize = noiseSize;
    this.fields = new FieldMap(noiseData, noiseSize);
    this.airports = airports;
    const N = LC_N, data = (this.data = new Uint8Array(N * N * 4));
    const S = new Simplex(9001), T = new Simplex(9002);
    const cell = SIZE / N;
    for (let i = 0; i < N; i++) {
      const z = -HALF + (i + 0.5) * cell;
      for (let j = 0; j < N; j++) {
        const x = -HALF + (j + 0.5) * cell;
        const h = gen.finalAt(x, z), sl = gen.slopeAt(x, z);
        let urban = 0;
        for (const t of towns) {
          const d = Math.hypot(x - t.x, z - t.z);
          if (d > t.r * 1.4) continue;
          urban = Math.max(urban, 1 - smooth(t.r * 0.7, t.r * 1.08, d + S.noise(x / 700, z / 700) * t.r * 0.18));
        }
        let apt = 0;
        for (const a of airports) {
          if (Math.hypot(x - a.x, z - a.z) > a._radius + 400) continue;
          let dm = 1e9;
          for (const p of a._paved) {
            const h = (p.heading * Math.PI) / 180, dx = x - p.cx, dz = z - p.cz;
            const u = Math.abs(dx * Math.sin(h) - dz * Math.cos(h)) - p.length / 2, v = Math.abs(dx * Math.cos(h) + dz * Math.sin(h)) - p.width / 2;
            dm = Math.min(dm, Math.hypot(Math.max(u, 0), Math.max(v, 0)));
          }
          apt = Math.max(apt, 1 - smooth(120, 320, dm));
        }
        let lake = 0;
        for (const L of lakes) lake = Math.max(lake, 1 - smooth(L.r * 1.1, L.r * 1.5, Math.hypot(x - L.x, z - L.z)));
        const fn = 0.5 + 0.5 * S.fbm(x / 3800, z / 3800, 4) + 0.18 * T.noise(x / 900, z / 900);
        const thr = h < 120 ? 0.6 : h < 500 ? mix(0.6, 0.48, smooth(120, 500, h)) : mix(0.48, 0.36, smooth(500, 1100, h));
        let forest = smooth(thr - 0.04, thr + 0.04, fn) * (1 - smooth(0.65, 0.95, sl)) * smooth(2, 10, h) * (1 - smooth(1250, 1500, h));
        forest *= (1 - urban) * (1 - apt) * (1 - lake * 0.8);
        let farm = (1 - smooth(0.1, 0.22, sl)) * smooth(3, 12, h) * (1 - smooth(300, 450, h)) * smooth(-0.62, -0.25, T.fbm(x / 6000 + 3, z / 6000, 3));
        farm *= (1 - forest) * (1 - urban) * (1 - apt) * (1 - lake);
        const dry = clamp(0.5 + 0.5 * S.fbm(x / 7000 + 11, z / 7000, 3) + 0.25 * smooth(300, 900, h), 0, 1);
        const k = (i * N + j) * 4;
        data[k] = forest * 255; data[k + 1] = urban * 255; data[k + 2] = farm * 255; data[k + 3] = dry * 255;
      }
    }
    this.tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.needsUpdate = true;

    // global height (half float) and normal textures from the final coarse grid
    const M = NC - 1, F = gen.F;
    const hdat = new Uint16Array(M * M), ndat = new Uint8Array(M * M * 4);
    for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) {
      const k = i * NC + j;
      hdat[i * M + j] = THREE.DataUtils.toHalfFloat(F[k]);
      const hl = F[i * NC + Math.max(j - 1, 0)], hr = F[i * NC + Math.min(j + 1, M)];
      const hu = F[Math.max(i - 1, 0) * NC + j], hd = F[Math.min(i + 1, M) * NC + j];
      const nx = hl - hr, ny = 2 * COARSE, nz = hu - hd, il = 1 / Math.hypot(nx, ny, nz);
      ndat[(i * M + j) * 4] = (nx * il * 0.5 + 0.5) * 255;
      ndat[(i * M + j) * 4 + 1] = (nz * il * 0.5 + 0.5) * 255;
      ndat[(i * M + j) * 4 + 3] = 255;
    }
    this.heightTex = new THREE.DataTexture(hdat, M, M, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.magFilter = this.heightTex.minFilter = THREE.LinearFilter;
    this.heightTex.needsUpdate = true;
    this.normalTex = new THREE.DataTexture(ndat, M, M, THREE.RGBAFormat);
    this.normalTex.magFilter = THREE.LinearFilter;
    this.normalTex.minFilter = THREE.LinearMipmapLinearFilter;
    this.normalTex.generateMipmaps = true;
    this.normalTex.needsUpdate = true;
  }

  sample(x, z, c) {
    const N = LC_N;
    const fx = clamp((x + HALF) / SIZE * N - 0.5, 0, N - 1.001), fz = clamp((z + HALF) / SIZE * N - 0.5, 0, N - 1.001);
    const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i, d = this.data;
    const k = (i * N + j) * 4 + c;
    return mix(mix(d[k], d[k + 4], tx), mix(d[k + N * 4], d[k + N * 4 + 4], tx), tz) / 255;
  }

  // Same forest mask as the terrain shader (minus derivative-dependent bits).
  forest(x, z) {
    const n2 = sampleTile(this.noise, this.noiseSize, x / 410, z / 410, 0);
    const n3 = sampleTile(this.noise, this.noiseSize, x / 53, z / 53, 0);
    const n5 = sampleTile(this.noise, this.noiseSize, x / 170, z / 170, 0);
    const v = this.sample(x, z, 0) + (n2 - 0.5) * 0.35 + (n3 - 0.5) * 0.22 + (n5 - 0.5) * 0.3;
    return smooth(0.46, 0.56, v);
  }
  urban(x, z) {
    const n2 = sampleTile(this.noise, this.noiseSize, x / 410, z / 410, 1);
    return smooth(0.3, 0.65, this.sample(x, z, 1) + (n2 - 0.5) * 0.3);
  }
  farm(x, z) { return this.sample(x, z, 2); }
  // farmland or enclosed pasture (mirrors the terrain shader's 'pastoral' mask)
  enclosed(x, z) {
    const h = this.gen.finalAt(x, z), sl = this.gen.slopeAt(x, z);
    const sG = 1 - 1 / Math.sqrt(1 + sl * sl);
    const p = 0.9 * (1 - smooth(420, 620, h)) * (1 - smooth(0.05, 0.1, sG)) * smooth(2, 8, h) * (1 - smooth(0.2, 0.5, this.sample(x, z, 1)));
    let apt = 1;
    for (const a of this.airports) apt *= smooth(a._radius, a._radius + 200, Math.hypot(x - a.x, z - a.z));
    return Math.max(this.farm(x, z), p * apt);
  }
}
