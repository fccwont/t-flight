// Deterministic noise helpers (seeded): simplex 2D, fbm, ridged multifractal, hash, PRNG.
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function hash2(ix, iy, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = new Float32Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 0, 1, 0, -1, 0.7, 0.7, -0.7, 0.7, 0.7, -0.7, -0.7, -0.7]);

export class Simplex {
  constructor(seed) {
    const r = rng(seed), p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    this.perm = new Uint8Array(512);
    this.pmod = new Uint8Array(512);
    for (let i = 0; i < 512; i++) { this.perm[i] = p[i & 255]; this.pmod[i] = this.perm[i] % 12; }
  }
  // returns approx [-1, 1]
  noise(xin, yin) {
    const perm = this.perm, pm = this.pmod;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s), j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { const g = pm[ii + perm[jj]] * 2; t0 *= t0; n += t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { const g = pm[ii + i1 + perm[jj + j1]] * 2; t1 *= t1; n += t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { const g = pm[ii + 1 + perm[jj + 1]] * 2; t2 *= t2; n += t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2); }
    return 70 * n;
  }
  // fbm in [-1,1]-ish
  fbm(x, y, oct, lac = 2.03, gain = 0.5) {
    let s = 0, a = 1, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      s += a * this.noise(x * f + i * 17.3, y * f - i * 9.1);
      norm += a; a *= gain; f *= lac;
    }
    return s / norm;
  }
  // ridged multifractal in [0,1]
  ridged(x, y, oct, lac = 2.1, gain = 0.5) {
    let s = 0, a = 0.5, f = 1, w = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      let n = 1 - Math.abs(this.noise(x * f + i * 31.7, y * f + i * 11.3));
      n *= n;
      n *= w;
      w = clamp(n * 2, 0, 1);
      s += n * a; norm += a;
      a *= gain; f *= lac;
    }
    return s / norm;
  }
}

// Tileable value-noise fbm texture data (RGBA8), 4 independent channels; also sampled from JS.
export function tileNoiseData(size, seed) {
  const data = new Uint8Array(size * size * 4);
  const chans = [
    { base: 8, oct: 5, seed: seed },
    { base: 16, oct: 4, seed: seed + 101 },
    { base: 4, oct: 6, seed: seed + 202 },
    { base: 32, oct: 3, seed: seed + 303 },
  ];
  // periodic gradient (Perlin) noise — avoids the grid artifacts of value noise
  const vn = (x, y, P, sd) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const m = (v) => ((v % P) + P) % P;
    const g = (gx, gy, dx, dy) => { const a = hash2(m(gx), m(gy), sd) * 6.2831853; return Math.cos(a) * dx + Math.sin(a) * dy; };
    const a = g(ix, iy, fx, fy), b = g(ix + 1, iy, fx - 1, fy), c = g(ix, iy + 1, fx, fy - 1), d = g(ix + 1, iy + 1, fx - 1, fy - 1);
    return mix(mix(a, b, ux), mix(c, d, ux), uy);
  };
  for (let c = 0; c < 4; c++) {
    const { base, oct, seed: sd } = chans[c];
    let mn = Infinity, mx = -Infinity;
    const tmp = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let s = 0, a = 1, P = base;
      for (let o = 0; o < oct; o++) {
        s += a * vn((x / size) * P, (y / size) * P, P, sd + o * 7);
        a *= 0.5; P *= 2;
      }
      tmp[y * size + x] = s;
      if (s < mn) mn = s; if (s > mx) mx = s;
    }
    for (let i = 0; i < size * size; i++) data[i * 4 + c] = Math.round(((tmp[i] - mn) / (mx - mn)) * 255);
  }
  return data;
}

// Bilinear sample of an RGBA8 tile (repeat wrap), channel c, uv in texture repeats. Returns 0..1
export function sampleTile(data, size, u, v, c) {
  const x = u * size - 0.5, y = v * size - 0.5;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const m = size - 1;
  const x0 = ix & m, x1 = (ix + 1) & m, y0 = iy & m, y1 = (iy + 1) & m;
  const a = data[(y0 * size + x0) * 4 + c], b = data[(y0 * size + x1) * 4 + c];
  const cc = data[(y1 * size + x0) * 4 + c], d = data[(y1 * size + x1) * 4 + c];
  return mix(mix(a, b, fx), mix(cc, d, fx), fy) / 255;
}
