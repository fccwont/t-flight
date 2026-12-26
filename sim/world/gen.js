// Procedural archipelago height model.
// One continuous function height(x, z) defines the terrain; the rendered finest LOD and groundAt()
// both sample it on the same fixed global grid (FINE m) with the same triangulation.
import { Simplex, clamp, mix, smooth } from './noise.js';

export const HALF = 40960;          // world spans [-HALF, HALF] in x and z
export const SIZE = HALF * 2;
export const FINE = 10;             // finest grid spacing (m)
export const COARSE = 80;           // macro grid spacing (m)
export const NC = SIZE / COARSE + 1; // 1025

const ISLANDS = [
  { x: 0, z: 0, rx: 25000, rz: 16500, rot: 0.1, hills: 1 },        // main island
  { x: 16000, z: 11000, rx: 9500, rz: 3800, rot: 0.55, hills: 1 },  // SE peninsula
  { x: -21000, z: 4000, rx: 8000, rz: 4500, rot: -0.35, hills: 1 }, // W peninsula
  { x: 14000, z: -11500, rx: 9000, rz: 4500, rot: -0.3, hills: 1 }, // NE lobe
  { x: 34500, z: 9500, rx: 6200, rz: 4300, rot: -0.45, hills: 0.8 }, // Eastisle (bridge across the strait)
  { x: -26500, z: 23500, rx: 4300, rz: 3100, rot: 0.3, hills: 0.5 }, // Southwest isle
  { x: -9000, z: -25500, rx: 2300, rz: 1500, rot: 0.6, hills: 0.4 }, // north islet
  { x: 18000, z: 24500, rx: 1500, rz: 1000, rot: -0.2, hills: 0.3 }, // south islet
];
const BAYS = [
  { x: 5500, z: 17800, rx: 3600, rz: 4200, rot: 0.2 },   // Tenby bay (harbor)
  { x: -2500, z: -18500, rx: 1100, rz: 5200, rot: 0.25 }, // north fjord
  { x: -20500, z: -8000, rx: 3600, rz: 3000, rot: 0.4 },  // west bay
  { x: 25500, z: -2500, rx: 2600, rz: 2200, rot: 0 },     // east cove
];

export class TerrainGen {
  constructor(seed = 1977) {
    this.s1 = new Simplex(seed);
    this.s2 = new Simplex(seed + 1);
    this.s3 = new Simplex(seed + 2);
    this.flats = [];   // airport flatten areas
    this.lakes = [];   // { x, z, r, level, depth }
    this.rivers = [];  // { pts: [[x, z]], lv: [level], w: [width] }
    this._rgrid = null;
    this.H = null;     // macro grid (pre-lake/airport)
    this.R = null;     // roughness grid
    this.F = null;     // final coarse grid (sampled from height())
  }

  // Large-scale shape: returns height; writes roughness into this._rough.
  macro(x, z) {
    const S = this.s1, T = this.s2;
    const wx = x + 2600 * S.fbm(x / 15000, z / 15000, 3), wz = z + 2600 * S.fbm(x / 15000 + 5.2, z / 15000 + 1.3, 3);
    let d = -1e9, hillK = 0;
    for (const is of ISLANDS) {
      const dx = wx - is.x, dz = wz - is.z, c = Math.cos(is.rot), s = Math.sin(is.rot);
      const lx = dx * c + dz * s, lz = -dx * s + dz * c;
      const r = Math.hypot(lx / is.rx, lz / is.rz);
      const dd = (1 - r) * Math.min(is.rx, is.rz);
      if (dd > d) { d = dd; hillK = is.hills; }
    }
    for (const b of BAYS) {
      const dx = wx - b.x, dz = wz - b.z, c = Math.cos(b.rot), s = Math.sin(b.rot);
      const lx = dx * c + dz * s, lz = -dx * s + dz * c;
      const r = Math.hypot(lx / b.rx, lz / b.rz);
      d = Math.min(d, (r - 1) * Math.min(b.rx, b.rz) * 1.5);
    }
    // coastline detail (meters)
    d += 2200 * S.fbm(x / 6500, z / 6500, 3) + 700 * T.fbm(x / 2300, z / 2300, 3) + 220 * S.fbm(x / 800 + 4, z / 800, 2);
    if (d < 0) {
      // continental shelf
      const e = -d;
      this._rough = 0.05;
      return -1.5 - 14 * smooth(0, 250, e) - 60 * smooth(200, 3000, e) - 160 * smooth(2500, 12000, e);
    }
    const cliff = smooth(0.35, 0.65, T.noise(x / 6000 + 3.1, z / 6000));
    const hills = (35 + 95 * (0.5 + 0.5 * S.fbm(x / 7000 + 9, z / 7000, 4)) + 35 * T.fbm(x / 1900, z / 1900, 3)) * hillK;
    let h = 1.6 * smooth(0, 70, d) + hills * mix(smooth(60, 2600, d), smooth(0, 220, d), cliff);
    // erosion-like valley network: sinuous incisions along noise zero-lines (two scales), deeper in hill country
    {
      const v1 = 1 - Math.abs(T.noise(wx / 2900 + 1.7, wz / 2900 - 4.1)), v2 = 1 - Math.abs(S.noise(wx / 1150 - 2.3, wz / 1150 + 6.2));
      const inc = Math.pow(v1, 5) * (14 + 0.22 * hills) + Math.pow(v2, 6) * (5 + 0.08 * hills) * (0.4 + 0.6 * v1);
      h -= inc * smooth(150, 1400, d) * hillK;
    }
    // mountain range across the north of the main island
    const ridgeZ = -8800 + 2300 * Math.sin(wx / 8500 + 1.0);
    const band = Math.abs(wz - ridgeZ) / 7600;
    const M = (1 - smooth(0.12, 1.0, band)) * smooth(1500, 7000, d) * smooth(-25000, -16000, x) * (1 - smooth(16000, 24000, x)) * (hillK > 0.9 ? 1 : 0);
    let rough = 0.12 + 0.25 * cliff * smooth(0, 300, d);
    if (M > 0.001) {
      // broad massif + ridged peaks (lower frequency, softer exponent -> less needle-like summits)
      const r = S.ridged(wx / 8200, wz / 8200, 6, 2.0, 0.47);
      const m2 = Math.pow(M, 1.3);
      h += m2 * (280 + 700 * (0.5 + 0.5 * S.fbm(wx / 12000 + 3.3, wz / 12000, 3))) + M * 1250 * Math.pow(r, 1.7) + M * 110 * T.fbm(x / 2500, z / 2500, 3);
      rough += 1.1 * M;
    }
    rough += 0.35 * smooth(150, 500, h);
    this._rough = rough;
    return h;
  }

  buildMacro() {
    const H = (this.H = new Float32Array(NC * NC)), R = (this.R = new Float32Array(NC * NC));
    for (let i = 0; i < NC; i++) {
      const z = -HALF + i * COARSE;
      for (let j = 0; j < NC; j++) {
        const x = -HALF + j * COARSE, k = i * NC + j;
        H[k] = this.macro(x, z);
        R[k] = this._rough;
      }
    }
  }

  // Catmull-Rom bicubic of a coarse grid
  _bicubic(G, x, z) {
    const fx = (x + HALF) / COARSE, fz = (z + HALF) / COARSE;
    let j = Math.floor(fx), i = Math.floor(fz);
    const tx = fx - j, tz = fz - i;
    const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const row = (ii) => {
      ii = ii < 0 ? 0 : ii > NC - 1 ? NC - 1 : ii;
      const b = ii * NC;
      const c = (jj) => G[b + (jj < 0 ? 0 : jj > NC - 1 ? NC - 1 : jj)];
      return cr(c(j - 1), c(j), c(j + 1), c(j + 2), tx);
    };
    return cr(row(i - 1), row(i), row(i + 1), row(i + 2), tz);
  }

  // Bilinear sample of the macro grid (cheap)
  macroAt(x, z) {
    const fx = clamp((x + HALF) / COARSE, 0, NC - 1.001), fz = clamp((z + HALF) / COARSE, 0, NC - 1.001);
    const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i, H = this.H, k = i * NC + j;
    return mix(mix(H[k], H[k + 1], tx), mix(H[k + NC], H[k + NC + 1], tx), tz);
  }

  // Final continuous height (meters) at any point.
  height(x, z) {
    if (x < -HALF || x > HALF || z < -HALF || z > HALF) return -200;
    let h = this._bicubic(this.H, x, z);
    const r = this._bicubic(this.R, x, z);
    const S = this.s3;
    // fine detail (wavelengths below the macro grid), scaled by roughness
    const rr = r > 0 ? r : 0;
    let det = 9 * S.noise(x / 420, z / 420) + 3.5 * S.noise(x / 170 + 7.7, z / 170) + 1.2 * S.noise(x / 65, z / 65 + 3.3);
    // mountains: sharp ridges, spurs and gullies (ridged multifractal at two scales)
    const mk = smooth(0.35, 1.0, rr);
    if (mk > 0) det += mk * (30 * S.ridged(x / 1100 + 2.2, z / 1100, 3) + 11 * S.ridged(x / 360 - 1.3, z / 360 + 4.1, 2) - 18);
    // keep beaches & shallow water smooth
    const coast = smooth(-6, 2, h) * (1 - smooth(4, 30, h));
    h += det * rr * (1 - 0.85 * coast);
    // rivers: channel + valley carved into the terrain
    if (this.rivers.length) h = this._riverCarve(x, z, h);
    // lakes
    for (let n = 0; n < this.lakes.length; n++) {
      const L = this.lakes[n];
      const dx = x - L.x, dz = z - L.z;
      const d2 = dx * dx + dz * dz, ro = L.r * 1.7;
      if (d2 > ro * ro) continue;
      const ang = Math.atan2(dz, dx);
      const rad = L.r * (1 + 0.22 * Math.sin(ang * 3 + L.ph) + 0.12 * Math.sin(ang * 5 + L.ph * 2.1));
      const d = Math.sqrt(d2) / rad;
      if (d < 1) h = Math.min(h, L.level - 0.6 - L.depth * (1 - d * d));
      // raise the rim so the water disc never leaks
      const rim = L.level + 1.2 + 6 * smooth(1, 1.5, d);
      if (d >= 1) h = Math.max(h, mix(rim, h, smooth(1.0, 1.6, d)));
    }
    // airports: flatten (exact elevation within the footprint, smooth blend outside)
    for (let n = 0; n < this.flats.length; n++) {
      const f = this.flats[n];
      if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      let dist = 1e9;
      for (let k = 0; k < f.rects.length; k++) {
        const q = f.rects[k];
        const dx = x - q.cx, dz = z - q.cz;
        const u = Math.abs(dx * q.dx + dz * q.dz) - q.hl, v = Math.abs(dx * q.rx + dz * q.rz) - q.hw;
        const dd = u > 0 || v > 0 ? Math.hypot(Math.max(u, 0), Math.max(v, 0)) : 0;
        if (dd < dist) dist = dd;
      }
      if (dist < f.blend) {
        const w = 1 - smooth(0, f.blend, dist);
        h = mix(h, f.elev, w);
      }
    }
    return h;
  }

  // Height of the fine-grid vertex (j, i) — exactly what the finest LOD renders.
  vertex(j, i) {
    return this.height(-HALF + j * FINE, -HALF + i * FINE);
  }

  // Exact surface height of the fine triangulation (diagonal from (j+1,i) to (j,i+1)).
  surface(x, z) {
    const fx = (x + HALF) / FINE, fz = (z + HALF) / FINE;
    const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i;
    const c = this._cell;
    if (!c || c.j !== j || c.i !== i) {
      this._cell = { j, i, a: this.vertex(j, i), b: this.vertex(j + 1, i), c: this.vertex(j, i + 1), d: this.vertex(j + 1, i + 1) };
    }
    const { a, b, c: cc, d } = this._cell;
    return tx + tz <= 1 ? a + (b - a) * tx + (cc - a) * tz : d + (cc - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  addFlat(elev, rects, blend) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const rs = rects.map((r) => {
      const h = (r.heading * Math.PI) / 180;
      const q = { cx: r.cx, cz: r.cz, dx: Math.sin(h), dz: -Math.cos(h), rx: Math.cos(h), rz: Math.sin(h), hl: r.length / 2, hw: r.width / 2 };
      const ext = Math.hypot(q.hl, q.hw) + blend;
      minX = Math.min(minX, r.cx - ext); maxX = Math.max(maxX, r.cx + ext);
      minZ = Math.min(minZ, r.cz - ext); maxZ = Math.max(maxZ, r.cz + ext);
      return q;
    });
    this.flats.push({ elev, rects: rs, blend, minX, maxX, minZ, maxZ });
  }


  // ------------------------------------------------------------- rivers
  // Traces rivers downhill over the macro grid from upland sources to the sea / a lake / another river.
  // Drainage network: priority-flood over a 160 m grid from the sea / lakes (airports impassable), flow
  // accumulation, then rivers along the cells that drain a large enough area.
  buildRivers(airports, towns) {
    const st = 2, n = (NC - 1) / st + 1, cs = COARSE * st, H = this.H;
    const N = n * n, hh = new Float32Array(N), seen = new Uint8Array(N), parent = new Int32Array(N).fill(-1), order = new Int32Array(N);
    const outlet = new Float32Array(N).fill(NaN);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const k = i * n + j, x = -HALF + j * cs, z = -HALF + i * cs;
      let h = H[(i * st) * NC + j * st];
      for (const a of airports) if (Math.hypot(x - a.x, z - a.z) < a._radius + 700) h += 1e4;
      hh[k] = h;
      if (h < -0.5) outlet[k] = 0.3;
      for (const L of this.lakes) if (Math.hypot(x - L.x, z - L.z) < L.r * 0.8) outlet[k] = L.level;
    }
    // binary min-heap of (key, cell)
    const hk = new Float64Array(N + 8), hc = new Int32Array(N + 8); let hn = 0;
    const push = (key, c) => { let i = hn++; while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= key) break; hk[i] = hk[p]; hc[i] = hc[p]; i = p; } hk[i] = key; hc[i] = c; };
    const pop = () => { const c = hc[0], key = hk[--hn], cc = hc[hn]; let i = 0; for (;;) { let l = 2 * i + 1; if (l >= hn) break; if (l + 1 < hn && hk[l + 1] < hk[l]) l++; if (hk[l] >= key) break; hk[i] = hk[l]; hc[i] = hc[l]; i = l; } hk[i] = key; hc[i] = cc; return c; };
    const fill = new Float32Array(N);
    for (let k = 0; k < N; k++) if (!isNaN(outlet[k])) { seen[k] = 1; fill[k] = hh[k]; push(hh[k], k); }
    let on = 0;
    while (hn > 0) {
      const c = pop(); order[on++] = c;
      const ci = (c / n) | 0, cj = c - ci * n;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ii = ci + di, jj = cj + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const k = ii * n + jj;
        if (seen[k]) continue;
        seen[k] = 1; parent[k] = c;
        fill[k] = Math.max(hh[k], fill[c] + 0.001);
        push(fill[k], k);
      }
    }
    const acc = new Float32Array(N);
    for (let q = on - 1; q >= 0; q--) { const c = order[q]; if (hh[c] > 0 && hh[c] < 5000) acc[c] += 1; if (parent[c] >= 0) acc[parent[c]] += acc[c]; }
    const A = 650; // cells (~17 km2)
    const isR = (k) => acc[k] >= A && isNaN(outlet[k]) && hh[k] < 5000;
    const hasUp = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (isR(k) && parent[k] >= 0) hasUp[parent[k]] = 1;
    const heads = [];
    for (let k = 0; k < N; k++) if (isR(k) && !hasUp[k]) heads.push(k);
    heads.sort((a, b) => acc[a] - acc[b]);
    const owner = new Int32Array(N).fill(-1), out = [], S = this.s3;
    const cxz = (k) => [-HALF + (k % n) * cs, -HALF + ((k / n) | 0) * cs];
    for (const h0 of heads) {
      const cells = [];
      let k = h0, join = -1;
      while (k >= 0) {
        if (owner[k] >= 0) { join = k; break; }
        cells.push(k);
        if (!isNaN(outlet[k])) break;
        k = parent[k];
      }
      if (join >= 0) cells.push(join);
      if (cells.length < 18) continue;
      const ri = out.length;
      for (const c of cells) if (owner[c] < 0) owner[c] = ri;
      // smooth, resample to 45 m, add meanders
      let P = cells.map(cxz);
      for (let it = 0; it < 4; it++) P = P.map((p, i) => (i === 0 || i === P.length - 1) ? p : [(P[i - 1][0] + 2 * p[0] + P[i + 1][0]) / 4, (P[i - 1][1] + 2 * p[1] + P[i + 1][1]) / 4]);
      const pts = [], ac = [];
      for (let i = 0; i < P.length - 1; i++) {
        const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(L / 45));
        for (let t = 0; t < m; t++) { const f = t / m; pts.push([ax + (bx - ax) * f, az + (bz - az) * f]); ac.push(acc[cells[i]] * (1 - f) + acc[cells[i + 1]] * f); }
      }
      pts.push(P[P.length - 1]); ac.push(acc[cells[cells.length - 1]]);
      for (let i = 1; i < pts.length - 1; i++) {
        const tx = pts[i + 1][0] - pts[i - 1][0], tz = pts[i + 1][1] - pts[i - 1][1], tl = Math.hypot(tx, tz) || 1;
        const m = 55 * S.noise(i * 45 / 700 + ri * 13.1, 0.5) * Math.min(1, i / 8, (pts.length - 1 - i) / 8);
        pts[i] = [pts[i][0] - tz / tl * m, pts[i][1] + tx / tl * m];
      }
      const lv = [];
      let cur = Infinity;
      for (const p of pts) { cur = Math.min(cur, this.macroAt(p[0], p[1]) - 1.5); lv.push(cur); }
      const last = cells[cells.length - 1];
      let endLv = !isNaN(outlet[last]) ? outlet[last] : null;
      if (join >= 0 && owner[join] !== ri) {
        const R = out[owner[join]];
        let bi = 0, bd = Infinity;
        R.pts.forEach((q, i) => { const d = Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]); if (d < bd) { bd = d; bi = i; } });
        endLv = R.lv[bi];
        pts[pts.length - 1] = R.pts[bi].slice();
      }
      if (endLv !== null) for (let i = 0; i < lv.length; i++) lv[i] = Math.max(lv[i], endLv);
      if (!isNaN(outlet[last]) && outlet[last] <= 0.3) { lv[lv.length - 1] = 0.3; }
      const w = ac.map((a) => 5 + 9 * Math.log2(1 + a / A));
      out.push({ pts, lv, w });
    }
    this.rivers = out;
    this._indexRivers();
    return out;
  }

  _indexRivers() {
    const C = 400, M = 450, g = new Map();
    this._rcell = C;
    this.rivers.forEach((R, ri) => {
      for (let i = 0; i < R.pts.length - 1; i++) {
        const [ax, az] = R.pts[i], [bx, bz] = R.pts[i + 1];
        const x0 = Math.floor((Math.min(ax, bx) - M) / C), x1 = Math.floor((Math.max(ax, bx) + M) / C);
        const z0 = Math.floor((Math.min(az, bz) - M) / C), z1 = Math.floor((Math.max(az, bz) + M) / C);
        for (let X = x0; X <= x1; X++) for (let Z = z0; Z <= z1; Z++) {
          const k = X * 4096 + Z;
          let l = g.get(k); if (!l) g.set(k, (l = []));
          l.push(ri, i);
        }
      }
    });
    this._rgrid = g;
  }

  // nearest river point: { d (m from centre line), lv (water level), half (half width) } or null
  riverAt(x, z) {
    if (!this._rgrid) return null;
    const l = this._rgrid.get(Math.floor(x / this._rcell) * 4096 + Math.floor(z / this._rcell));
    if (!l) return null;
    let bd = 1e9, blv = 0, bw = 0;
    for (let k = 0; k < l.length; k += 2) {
      const R = this.rivers[l[k]], i = l[k + 1];
      const [ax, az] = R.pts[i], [bx, bz] = R.pts[i + 1];
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / l2, 0, 1);
      const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
      if (d < bd) { bd = d; blv = mix(R.lv[i], R.lv[i + 1], t); bw = mix(R.w[i], R.w[i + 1], t); }
    }
    return bd < 1e9 ? { d: bd, lv: blv, half: bw / 2 } : null;
  }
  // distance from the river bank (negative in the water); 1e9 far away
  riverDist(x, z) { const r = this.riverAt(x, z); return r ? r.d - r.half : 1e9; }

  _riverCarve(x, z, h) {
    const r = this.riverAt(x, z);
    if (!r) return h;
    const { d, lv, half } = r;
    let tgt;
    if (d < half) { const u = d / half; tgt = lv - (0.8 + half * 0.12) * (1 - u * u) - 0.4; }
    else { const e = d - half; tgt = lv + 0.4 + e * 0.16 + Math.max(0, e - 120) * Math.max(0, e - 120) * 0.004; }
    // soft minimum so the valley floor blends into the hillsides
    const k = 2.5, m = k - Math.abs(h - tgt);
    return Math.min(h, tgt) - (m > 0 ? (m * m) / (4 * k) : 0);
  }

  // Final coarse grid sampled from height() — used for textures, map, placement.
  buildFinal() {
    const F = (this.F = new Float32Array(NC * NC));
    for (let i = 0; i < NC; i++) {
      const z = -HALF + i * COARSE;
      for (let j = 0; j < NC; j++) F[i * NC + j] = this.height(-HALF + j * COARSE, z);
    }
  }

  finalAt(x, z) {
    const fx = clamp((x + HALF) / COARSE, 0, NC - 1.001), fz = clamp((z + HALF) / COARSE, 0, NC - 1.001);
    const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i, H = this.F, k = i * NC + j;
    return mix(mix(H[k], H[k + 1], tx), mix(H[k + NC], H[k + NC + 1], tx), tz);
  }

  slopeAt(x, z) {
    const e = COARSE;
    const gx = (this.finalAt(x + e, z) - this.finalAt(x - e, z)) / (2 * e);
    const gz = (this.finalAt(x, z + e) - this.finalAt(x, z - e)) / (2 * e);
    return Math.hypot(gx, gz);
  }
}
