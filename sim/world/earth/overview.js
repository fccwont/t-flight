// Country overview of the earth world (tools/earth/bake_overview.mjs): coarse height + land cover of every tile, loaded
// or not. Used by the moving map (sim/ui/map.js) and EarthWorld.mapCanvas; near the aircraft the map refines it with
// the full-resolution loaded tiles.
import { tileName } from './geo.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
// hypsometric tint up to the high Anatolian mountains: [height m, r, g, b]
const TINT = [[0, 198, 214, 172], [150, 208, 220, 176], [500, 226, 222, 178], [1000, 226, 208, 162], [1600, 208, 184, 146], [2300, 188, 168, 146], [3000, 204, 198, 192], [3800, 240, 240, 240]];
const RAMP = (() => {
  const a = new Uint8Array(4000 * 3);
  for (let h = 0, q = 0; h < 4000; h++) {
    while (q < TINT.length - 2 && h > TINT[q + 1][0]) q++;
    const A = TINT[q], B = TINT[q + 1], t = clamp01((h - A[0]) / (B[0] - A[0]));
    for (let c = 0; c < 3; c++) a[h * 3 + c] = A[c + 1] + (B[c + 1] - A[c + 1]) * t;
  }
  return a;
})();

async function gunzip(buf) {
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return buf; // already unpacked by the server
  return new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

export class EarthOverview {
  static async load(base) {
    const [m, b] = await Promise.all([fetch(base + 'overview.json'), fetch(base + 'overview.bin.gz')]);
    if (!m.ok || !b.ok) throw new Error('no overview');
    return new EarthOverview(await m.json(), await gunzip(new Uint8Array(await b.arrayBuffer())));
  }
  constructor(meta, bin) {
    Object.assign(this, meta);
    const P = this.w * this.h, buf = bin.buffer.slice(bin.byteOffset, bin.byteOffset + P * 5);
    this.height = new Int16Array(buf, 0, P);
    this.tree = new Uint8Array(buf, P * 2, P); this.built = new Uint8Array(buf, P * 3, P); this.water = new Uint8Array(buf, P * 4, P);
  }
  bounds(geo) {
    const [minX, minZ] = geo.toXZ(this.la1, this.lo0), [maxX, maxZ] = geo.toXZ(this.la0, this.lo1);
    return { minX, maxX, minZ, maxZ };
  }

  // same interface as makePainter() in sim/ui/map.js: paint(x, z, D, o, detail) writes RGBA, returns 0 land / 1 sea /
  // 2 lake. detail = metres per pixel of a close-up raster (0 = overview only).
  painter(world) {
    const { w: W, h: H, px: PX, height: F, tree, built, water, nodata } = this, geo = world.geo;
    const b = this.bounds(geo), kx = W / (b.maxX - b.minX), kz = H / (b.maxZ - b.minZ), cellX = 1 / kx, cellZ = 1 / kz;
    const at = (i, j, d) => { const v = F[(i < 0 ? 0 : i >= H ? H - 1 : i) * W + (j < 0 ? 0 : j >= W ? W - 1 : j)]; return v === nodata ? d : v; };
    const put = (D, o, h, gx, gz, f, u, w, dim) => {
      if (h < 0 || (w > 0.5 && h < 2)) { D[o] = 150; D[o + 1] = 194; D[o + 2] = 224; D[o + 3] = 255; return 1; }
      if (w > 0.5) { D[o] = 150; D[o + 1] = 194; D[o + 2] = 224; D[o + 3] = 255; return 2; }
      const k = Math.min(3999, h | 0) * 3;
      let r = RAMP[k], g = RAMP[k + 1], bl = RAMP[k + 2];
      f = clamp01((f - 0.15) / 0.5) * 0.7; u = clamp01((u - 0.12) / 0.4) * 0.85;
      r += (146 - r) * f; g += (184 - g) * f; bl += (126 - bl) * f;
      r += (240 - r) * u; g += (216 - g) * u; bl += (150 - bl) * u;
      // hillshade: light from the north-west, 45° up
      const lam = (0.5 * gx + 0.7071 + 0.5 * gz) / Math.sqrt(gx * gx + 1 + gz * gz) / 0.7071;
      const s = Math.min(1.22, Math.max(0.5, 1 + (lam - 1) * 0.85));
      r *= s; g *= s; bl *= s;
      if (dim) { const l = (r + g + bl) / 3; r += (l * 0.9 - r) * 0.7; g += (l * 0.9 - g) * 0.7; bl += (l * 0.92 - bl) * 0.7; } // region not installed
      D[o] = r; D[o + 1] = g; D[o + 2] = bl; D[o + 3] = 255;
      return 0;
    };
    const installed = new Set([...world.tileSet.tiles.keys()]);
    const paint = (x, z, D, o, detail) => {
      if (detail) {
        const t = world.tileSet.tileAt(x, z);
        if (t) {
          const e = Math.max(t.dz, detail), h = t.heightAt(x, z), ex = (e < 120 ? 1.8 : 3) / (2 * e);
          return put(D, o, h, (t.heightAt(x + e, z) - t.heightAt(x - e, z)) * ex, (t.heightAt(x, z + e) - t.heightAt(x, z - e)) * ex, t.coverAt(x, z, 0), t.coverAt(x, z, 1), t.waterAt(x, z), false);
        }
      }
      const fx = (x - b.minX) * kx - 0.5, fz = (z - b.minZ) * kz - 0.5, j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i;
      const near = F[Math.min(H - 1, Math.max(0, Math.round(fz))) * W + Math.min(W - 1, Math.max(0, Math.round(fx)))];
      if (near === nodata) { D[o] = 150; D[o + 1] = 194; D[o + 2] = 224; D[o + 3] = 255; return 1; }
      const mix = (a) => { const q = (m, n) => a[Math.min(H - 1, Math.max(0, m)) * W + Math.min(W - 1, Math.max(0, n))]; return ((q(i, j) * (1 - tx) + q(i, j + 1) * tx) * (1 - tz) + (q(i + 1, j) * (1 - tx) + q(i + 1, j + 1) * tx) * tz) / 255; };
      const a = at(i, j, near), c = at(i, j + 1, near), d = at(i + 1, j, near), e = at(i + 1, j + 1, near);
      const h = (a * (1 - tx) + c * tx) * (1 - tz) + (d * (1 - tx) + e * tx) * tz;
      const gx = ((c - a) * (1 - tz) + (e - d) * tz) / cellX * 5, gz = ((d - a) * (1 - tx) + (e - c) * tx) / cellZ * 5;
      const lat = Math.floor(this.la1 - (fz + 0.5) / PX), lon = Math.floor(this.lo0 + (fx + 0.5) / PX);
      return put(D, o, h, gx, gz, mix(tree), mix(built), mix(water), !installed.has(tileName(lat, lon)));
    };
    // detailKey: a close-up raster is out of date once other tiles are loaded
    return { b, span: b.maxX - b.minX, spanZ: b.maxZ - b.minZ, paint, hasDetail: true, detailS: 0.004, detailKey: () => { let n = 0; for (const t of world.tileSet.tiles.values()) if (t.loaded) n = (n * 31 + t.lat * 100 + t.lon) | 0; return n; } };
  }
}

// larger cities for the map labels (city centre, degrees): [name, lat, lon, big]
export const CITIES = [['İstanbul', 41.01, 28.96, 1], ['Ankara', 39.93, 32.86, 1], ['İzmir', 38.42, 27.14, 1], ['Bursa', 40.19, 29.06, 1], ['Antalya', 36.89, 30.70, 1], ['Adana', 36.99, 35.33, 1], ['Konya', 37.87, 32.49, 1], ['Gaziantep', 37.07, 37.38, 1],
  ['Diyarbakır', 37.91, 40.23, 1], ['Kayseri', 38.72, 35.49, 1], ['Eskişehir', 39.77, 30.52, 1], ['Samsun', 41.29, 36.33, 1], ['Trabzon', 41.00, 39.72, 1], ['Erzurum', 39.91, 41.27, 1], ['Van', 38.50, 43.38, 1], ['Edirne', 41.68, 26.56, 0], ['Çanakkale', 40.15, 26.41, 0], ['Balıkesir', 39.65, 27.88, 0],
  ['Denizli', 37.78, 29.09, 0], ['Muğla', 37.22, 28.36, 0], ['Isparta', 37.76, 30.55, 0], ['Afyon', 38.76, 30.54, 0], ['Kütahya', 39.42, 29.98, 0], ['Zonguldak', 41.45, 31.79, 0], ['Bolu', 40.74, 31.61, 0], ['Kastamonu', 41.38, 33.78, 0], ['Sinop', 42.03, 35.15, 0], ['Çorum', 40.55, 34.95, 0], ['Sivas', 39.75, 37.02, 0],
  ['Nevşehir', 38.62, 34.71, 0], ['Mersin', 36.80, 34.63, 0], ['Hatay', 36.20, 36.16, 0], ['Kahramanmaraş', 37.58, 36.93, 0], ['Şanlıurfa', 37.16, 38.80, 0], ['Malatya', 38.35, 38.31, 0], ['Elazığ', 38.67, 39.22, 0], ['Mardin', 37.31, 40.74, 0], ['Batman', 37.88, 41.13, 0], ['Rize', 41.02, 40.52, 0], ['Artvin', 41.18, 41.82, 0], ['Kars', 40.60, 43.10, 0], ['Ağrı', 39.72, 43.05, 0], ['Hakkari', 37.57, 43.74, 0],
  // Greece
  ['Atina', 37.98, 23.73, 1], ['Selanik', 40.64, 22.94, 1], ['Kandiye', 35.34, 25.13, 1], ['Patras', 38.25, 21.73, 1], ['Larisa', 39.64, 22.42, 0], ['Volos', 39.36, 22.94, 0], ['Yanya', 39.66, 20.85, 0], ['Kavala', 40.94, 24.41, 0],
  ['Gümülcine', 41.12, 25.40, 0], ['Dedeağaç', 40.85, 25.87, 0], ['Kozani', 40.30, 21.79, 0], ['Serez', 41.09, 23.55, 0], ['Tripoli', 37.51, 22.37, 0], ['Kalamata', 37.04, 22.11, 0], ['Korint', 37.94, 22.93, 0], ['Halkida', 38.46, 23.60, 0],
  ['Hanya', 35.51, 24.02, 0], ['Rodos', 36.44, 28.22, 0], ['Korfu', 39.62, 19.92, 0], ['Midilli', 39.11, 26.55, 0], ['Sakız', 38.37, 26.14, 0]];
