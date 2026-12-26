// The island: procedural terrain (exact same triangles for rendering and wheel contact), airports with
// marked runways, taxiways, PAPI lights and windsocks, towns, forests and cumulus clouds.
(function () {
  const FS = window.FS;
  const { geometry, mat4, vec3 } = TE;
  const DEG = Math.PI / 180;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, t) => a + (b - a) * t;
  const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

  // ---------- Noise ----------
  function hash(ix, iy, seed) {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed), c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
    return mix(mix(a, b, ux), mix(c, d, ux), uy);
  }
  function fbm(x, y, octaves, seed) {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      s += vnoise(x * f, y * f, seed + i * 17) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  }
  function ridged(x, y, octaves, seed) {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(vnoise(x * f, y * f, seed + i * 31) * 2 - 1);
      s += n * n * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.1;
    }
    return s / norm;
  }
  function rng(seed) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Airports ----------
  // heading = direction of travel from ends[0]'s threshold. apron: side of the runway (+1 right, -1 left).
  FS.AIRPORTS = [
    { id: 'KTEN', name: 'Tenby Regional', x: 0, z: 0, elev: 25, heading: 0, length: 1600, width: 30, ends: ['36', '18'], apron: 1, papi: true, tower: true, valley: 900 },
    { id: 'KPEK', name: 'Peak Valley', x: 4800, z: -6800, elev: 430, heading: 70, length: 1200, width: 25, ends: ['07', '25'], apron: -1, papi: true, valley: 1700, valleyStretch: 0.25 },
    { id: 'X1G', name: 'Gull Island Strip', x: 7300, z: 3900, elev: 10, heading: 20, length: 750, width: 22, ends: ['02', '20'], apron: 1, grass: true, valley: 600 },
  ];
  for (const a of FS.AIRPORTS) {
    const h = a.heading * DEG;
    a.dir = [Math.sin(h), 0, -Math.cos(h)];
    a.right = [Math.cos(h), 0, Math.sin(h)];
    a.toWorld = (u, v, y = a.elev) => [a.x + a.dir[0] * u + a.right[0] * v, y, a.z + a.dir[2] * u + a.right[2] * v];
    a.toLocal = (x, z) => {
      const dx = x - a.x, dz = z - a.z;
      return [dx * a.dir[0] + dz * a.dir[2], dx * a.right[0] + dz * a.right[2]];
    };
  }

  // ---------- Terrain height (before triangulation) ----------
  const HALF = 10000, STEP = 40, N = HALF * 2 / STEP + 1;

  function rawHeight(x, z) {
    const shape = Math.hypot(x * 0.95, z * 1.05) / 9200 + 0.2 * (fbm(x / 2600 + 3, z / 2600, 3, 5) - 0.5);
    const mask = 1 - smooth(0.74, 1.0, shape);
    let land = 6 + 150 * fbm(x / 3200, z / 3200, 5, 11) ** 1.6 + 60 * fbm(x / 700, z / 700, 3, 23);
    // Mountains rise to the north
    const mtn = smooth(-3200, -8200, z) * (0.55 + 0.45 * fbm(x / 4000, z / 4000, 2, 41));
    land += 2100 * mtn * ridged(x / 3500, z / 3500, 5, 7);
    // A lake south-west of Tenby
    const lake = Math.hypot(x + 3600, z - 3000);
    land = mix(land, -10, 1 - smooth(450, 950, lake));
    let h = mix(-70, land, mask);
    for (const a of FS.AIRPORTS) {
      const [u, v] = a.toLocal(x, z);
      const du = Math.max(Math.abs(u) - a.length / 2 - 250, 0), dv = Math.max(Math.abs(v) - 320, 0);
      const d = Math.hypot(du * (a.valleyStretch || 0.6), dv);
      h = mix(h, a.elev, 1 - smooth(0, a.valley, d));
    }
    return h;
  }

  function airportInfluence(x, z, margin) {
    for (const a of FS.AIRPORTS) {
      const [u, v] = a.toLocal(x, z);
      if (Math.abs(u) < a.length / 2 + margin && Math.abs(v) < 320 + margin * 0.3) return true;
    }
    return false;
  }

  function terrainColor(x, z, h, slope) {
    const n = fbm(x / 120, z / 120, 2, 91), forest = fbm(x / 900, z / 900, 3, 77);
    if (h < 0.5) return mixc([0.55, 0.5, 0.36], [0.3, 0.32, 0.28], smooth(0, -20, h));
    if (h < 5) return [0.82, 0.76, 0.56];
    let c;
    if (h < 260 && forest < 0.55) {
      // Patchwork farmland
      const cx = Math.floor((x * 0.94 + z * 0.34) / 330), cz = Math.floor((z * 0.94 - x * 0.34) / 230);
      const pal = [[0.42, 0.55, 0.22], [0.55, 0.6, 0.25], [0.62, 0.55, 0.3], [0.33, 0.48, 0.2], [0.5, 0.52, 0.2], [0.68, 0.64, 0.38]];
      c = pal[Math.floor(hash(cx, cz, 3) * pal.length)];
    } else c = [0.32, 0.45, 0.2];
    if (forest > 0.55) c = mixc(c, [0.16, 0.3, 0.12], smooth(0.55, 0.6, forest));
    c = mixc(c, [0.45, 0.42, 0.38], smooth(0.45, 0.8, slope) * 0.9 + smooth(900, 1300, h) * 0.6);
    c = mixc(c, [0.95, 0.96, 1.0], smooth(1250, 1400, h + n * 150) * (1 - smooth(0.9, 1.3, slope)));
    const k = 0.88 + n * 0.24;
    return [c[0] * k, c[1] * k, c[2] * k];
  }
  FS.forestAt = (x, z) => fbm(x / 900, z / 900, 3, 77) > 0.58;

  // ---------- World ----------
  class World {
    constructor() {
      const t0 = performance.now();
      this.heights = new Float32Array(N * N);
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) this.heights[i * N + j] = rawHeight(-HALF + j * STEP, -HALF + i * STEP);
      }
      this.paved = []; // oriented rectangles { a, u0, u1, v0, v1, top, grass }
      for (const a of FS.AIRPORTS) this._layoutAirport(a);
      this.buildTime = performance.now() - t0;
    }

    _layoutAirport(a) {
      const W = a.width, L = a.length, rect = (u0, u1, v0, v1, top, grass = false) => this.paved.push({ a, u0, u1, v0, v1, top, grass });
      rect(-L / 2, L / 2, -W / 2, W / 2, a.elev + (a.grass ? 0.03 : 0.06), a.grass);
      if (a.grass) return;
      const s = a.apron, tv = s * (W / 2 + 95);
      rect(-L / 2 - 20, L / 2 + 20, tv - 8, tv + 8, a.elev + 0.05); // parallel taxiway
      for (const u of [-L / 2 + 10, 0, L / 2 - 10]) rect(u - 9, u + 9, Math.min(0, tv), Math.max(0, tv), a.elev + 0.05);
      rect(-200, 160, Math.min(tv, tv + s * 160), Math.max(tv, tv + s * 160), a.elev + 0.05); // apron
    }

    // Exact height of the rendered terrain triangles.
    terrainHeight(x, z) {
      const fx = (x + HALF) / STEP, fz = (z + HALF) / STEP;
      if (fx < 0 || fz < 0 || fx >= N - 1 || fz >= N - 1) return -70;
      const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i, H = this.heights;
      const a = H[i * N + j], b = H[i * N + j + 1], c = H[(i + 1) * N + j], d = H[(i + 1) * N + j + 1];
      return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
    }

    // What the wheels touch.
    groundAt(x, z) {
      for (const p of this.paved) {
        const [u, v] = p.a.toLocal(x, z);
        if (u >= p.u0 && u <= p.u1 && v >= p.v0 && v <= p.v1) return { height: p.top, grass: p.grass, paved: !p.grass };
      }
      const h = this.terrainHeight(x, z);
      return h < 0 ? { height: 0, water: true } : { height: h, grass: true };
    }

    nearestAirport(x, z) {
      let best = null, bd = Infinity;
      for (const a of FS.AIRPORTS) {
        const d = Math.hypot(a.x - x, a.z - z);
        if (d < bd) { bd = d; best = a; }
      }
      return { airport: best, distance: bd };
    }

    // Threshold position & heading for a runway end (index 0 or 1).
    runwayStart(a, end, back = 15) {
      const s = end === 0 ? 1 : -1;
      const p = a.toWorld(s * (-a.length / 2 + back), 0, 0);
      return { pos: p, heading: (a.heading + (end ? 180 : 0)) % 360, elev: a.elev };
    }

    // ---------- Meshes ----------
    terrainGeometry() {
      const H = this.heights, cnt = N * N;
      const positions = new Float32Array(cnt * 3), normals = new Float32Array(cnt * 3), colors = new Float32Array(cnt * 3);
      this.colors = colors;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          const k = i * N + j, x = -HALF + j * STEP, z = -HALF + i * STEP, h = H[k];
          const hl = H[i * N + Math.max(j - 1, 0)], hr = H[i * N + Math.min(j + 1, N - 1)];
          const hd = H[Math.max(i - 1, 0) * N + j], hu = H[Math.min(i + 1, N - 1) * N + j];
          const n = vec3.normalize([hl - hr, 2 * STEP, hd - hu]);
          positions[k * 3] = x; positions[k * 3 + 1] = h; positions[k * 3 + 2] = z;
          normals.set(n, k * 3);
          let c = terrainColor(x, z, h, Math.sqrt(1 - n[1] * n[1]) / n[1]);
          if (airportInfluence(x, z, 60)) c = [0.38, 0.52, 0.24]; // mown airport grass
          colors.set(c, k * 3);
        }
      }
      const indices = new Uint32Array((N - 1) * (N - 1) * 6);
      let p = 0;
      for (let i = 0; i < N - 1; i++) {
        for (let j = 0; j < N - 1; j++) {
          const a = i * N + j, b = a + 1, c = a + N, d = c + 1;
          indices[p++] = a; indices[p++] = c; indices[p++] = b;
          indices[p++] = b; indices[p++] = c; indices[p++] = d;
        }
      }
      return { positions, normals, colors, indices };
    }

    // Runways, taxiways, markings, buildings, parked aircraft.
    airportGeometry() {
      const box = geometry.box(), parts = [];
      const WHITE = [0.95, 0.95, 0.93], YELLOW = [0.95, 0.75, 0.1], ASPH = [0.22, 0.22, 0.23], TAXI = [0.3, 0.3, 0.3];
      const slab = (a, u, v, len, wid, y, thick, color) => {
        parts.push({ geo: box, matrix: mat4.fromTRS(a.toWorld(u, v, y), [0, -a.heading * DEG, 0], [wid, thick, len]), color });
      };
      for (const p of this.paved) {
        const a = p.a;
        const color = p.grass ? [0.42, 0.56, 0.26] : p.top - a.elev > 0.055 ? ASPH : TAXI;
        slab(a, (p.u0 + p.u1) / 2, (p.v0 + p.v1) / 2, p.u1 - p.u0, p.v1 - p.v0, p.top - 0.3, 0.6, color);
      }
      for (const a of FS.AIRPORTS) {
        const W = a.width, L = a.length, top = a.elev + 0.06, my = top + 0.008;
        if (a.grass) {
          for (let d = 0; d <= L; d += 60) for (const v of [-W / 2, W / 2]) slab(a, -L / 2 + d, v, 1.2, 1.2, a.elev + 0.25, 0.5, WHITE);
          for (const s of [1, -1]) for (let k = -3; k <= 3; k++) slab(a, s * (L / 2 - 2), k * 3, 1.5, 1.5, a.elev + 0.2, 0.4, WHITE);
          continue;
        }
        // Each end: threshold bars, number, touchdown zone, aiming point
        a.ends.forEach((name, e) => {
          const s = e === 0 ? 1 : -1;
          const m = (dist, v, len, wid, color = WHITE) => slab(a, s * (dist - L / 2 + len / 2), s * v, len, wid, my, 0.016, color);
          for (let k = 0; k < 4; k++) for (const sv of [-1, 1]) m(6, sv * (2.25 + k * 3.3) * (W / 30), 30, 1.8);
          drawNumber(name, (dist, v, len, wid) => m(dist, v, len, wid));
          for (const [dist, n] of [[150, 3], [450, 2], [600, 2]]) {
            if (dist > L / 2 - 100) continue;
            for (let k = 0; k < n; k++) for (const sv of [-1, 1]) m(dist, sv * (W / 2 - 3.2 - k * 2.6), 22, 1.8);
          }
          if (L > 900) for (const sv of [-1, 1]) m(300, sv * W * 0.27, 45, 6);
        });
        for (let d = 75; d < L - 75; d += 50) slab(a, -L / 2 + d + 15, 0, 30, 0.9, my, 0.016, WHITE);
        for (const v of [-W / 2 + 1, W / 2 - 1]) slab(a, 0, v, L, 0.9, my, 0.016, WHITE);
        // Taxiway centerline
        const tv = a.apron * (W / 2 + 95);
        slab(a, 0, tv, L + 30, 0.3, a.elev + 0.058, 0.016, YELLOW);
        for (const u of [-L / 2 + 10, 0, L / 2 - 10]) slab(a, u, tv / 2 + a.apron * (W / 4), 0.3, Math.abs(tv) - W / 2, a.elev + 0.058, 0.016, YELLOW);
        // Buildings along the far side of the apron
        const bv = tv + a.apron * 185;
        const bld = (u, v, w, h, d, color, roof) => {
          slab(a, u, v, d, w, a.elev + h / 2, h, color);
          if (roof) slab(a, u, v, d + 0.6, w + 0.6, a.elev + h + 0.3, 0.6, roof);
        };
        bld(-150, bv, 34, 11, 30, [0.72, 0.74, 0.76], [0.45, 0.2, 0.18]);
        bld(-100, bv, 34, 11, 30, [0.72, 0.74, 0.76], [0.25, 0.35, 0.5]);
        bld(40, bv + a.apron * 8, 24, 8, 70, [0.88, 0.86, 0.8], [0.35, 0.35, 0.37]);
        bld(120, bv, 10, 3, 14, [0.85, 0.5, 0.2], null); // fuel shack
        if (a.tower) {
          const tp = a.toWorld(-230, bv, 0);
          parts.push({ geo: geometry.cylinder(0.5, 1, 12), matrix: mat4.fromTRS([tp[0], a.elev + 9, tp[2]], [0, 0, 0], [6, 18, 6]), color: [0.85, 0.85, 0.82] });
          parts.push({ geo: box, matrix: mat4.fromTRS([tp[0], a.elev + 20, tp[2]], [0, 0.3, 0], [8, 4, 8]), color: [0.1, 0.15, 0.2] });
          parts.push({ geo: box, matrix: mat4.fromTRS([tp[0], a.elev + 22.3, tp[2]], [0, 0.3, 0], [9, 0.6, 9]), color: [0.3, 0.3, 0.3] });
          a.towerPos = [tp[0], a.elev + 21, tp[2]];
        }
        // Parked aircraft on the apron
        const liveries = [
          { stripe: [0.7, 0.1, 0.1], accent: [0.15, 0.15, 0.15] },
          { body: [0.95, 0.9, 0.7], stripe: [0.45, 0.25, 0.1], accent: [0.6, 0.3, 0.1] },
          { stripe: [0.1, 0.5, 0.25], accent: [0.9, 0.7, 0.1] },
          { body: [0.75, 0.82, 0.9], stripe: [0.1, 0.1, 0.4], accent: [0.9, 0.9, 0.9] },
        ];
        const count = a.tower ? 4 : 2;
        for (let i = 0; i < count; i++) {
          const pp = a.toWorld(-180 + i * 22, tv + a.apron * 120, a.elev + 1.37);
          const geo = FS.aircraftStaticGeometry(liveries[i % liveries.length]);
          parts.push({ geo, matrix: mat4.fromTRS(pp, [0, -(a.heading + (a.apron > 0 ? 90 : -90) + 180) * DEG, 0], [1, 1, 1]) });
        }
        a.papiSpots = [];
        if (a.papi) {
          a.ends.forEach((_, e) => {
            const s = e === 0 ? 1 : -1;
            const lights = [];
            for (let i = 0; i < 4; i++) lights.push(a.toWorld(s * (300 - L / 2), s * -(W / 2 + 12 + i * 9), a.elev + 0.7));
            a.papiSpots.push(lights);
          });
        }
      }
      return geometry.merge(parts);
    }

    // Houses in a few villages + trees in forests.
    sceneryGeometry() {
      const rand = rng(1234), box = geometry.box(), roof = geometry.cone(0.71, 1, 4), parts = [];
      const towns = [[2300, -500, 650, 320], [6300, 2600, 450, 140], [-2400, 4300, 400, 120], [3600, -6900, 300, 60], [-1500, -1800, 280, 60]];
      const roofs = [[0.6, 0.22, 0.15], [0.45, 0.2, 0.15], [0.3, 0.3, 0.32], [0.55, 0.35, 0.2]];
      const walls = [[0.92, 0.9, 0.84], [0.85, 0.8, 0.7], [0.95, 0.95, 0.95], [0.8, 0.75, 0.65]];
      for (const [cx, cz, r, n] of towns) {
        for (let k = 0; k < n; k++) {
          const ang = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
          const x = Math.round((cx + Math.cos(ang) * d) / 16) * 16, z = Math.round((cz + Math.sin(ang) * d) / 16) * 16;
          const h = this.terrainHeight(x, z);
          if (h < 3 || airportInfluence(x, z, 120)) continue;
          if (Math.abs(this.terrainHeight(x + 8, z) - h) > 3) continue;
          const w = 7 + rand() * 5, dp = 8 + rand() * 6, ht = 3 + rand() * 3 + (d < r * 0.25 && rand() < 0.3 ? 12 : 0), yaw = Math.floor(rand() * 2) * Math.PI / 2;
          parts.push({ geo: box, matrix: mat4.fromTRS([x, h + ht / 2 - 1, z], [0, yaw, 0], [w, ht + 2, dp]), color: walls[k % 4] });
          parts.push({ geo: roof, matrix: mat4.fromTRS([x, h + ht + 1.2, z], [0, yaw + Math.PI / 4, 0], [w * 1.05, 2.6, dp * 1.05]), color: roofs[(k * 7) % 4] });
        }
      }
      // Trees: dense near airports and towns, sparse elsewhere
      const tree = geometry.cone(0.5, 1, 5);
      let placed = 0;
      for (let tries = 0; tries < 60000 && placed < 7000; tries++) {
        const x = (rand() * 2 - 1) * 9500, z = (rand() * 2 - 1) * 9500;
        if (!FS.forestAt(x, z) || airportInfluence(x, z, 250)) continue;
        const h = this.terrainHeight(x, z);
        if (h < 6 || h > 1050) continue;
        const near = Math.min(...FS.AIRPORTS.map((a) => Math.hypot(a.x - x, a.z - z)));
        if (near > 5000 && rand() < 0.7) continue;
        const s = 8 + rand() * 10, g = 0.75 + rand() * 0.4;
        parts.push({ geo: tree, matrix: mat4.fromTRS([x, h + s * 0.45, z], [0, rand() * 3, 0], [s * 0.55, s, s * 0.55]), color: [0.13 * g, 0.3 * g, 0.12 * g] });
        placed++;
      }
      return geometry.merge(parts);
    }

    cloudGeometry(coverage, base) {
      const rand = rng(99), puff = geometry.sphere(0.5, 6, 9), parts = [];
      const count = Math.round(coverage * 90);
      for (let i = 0; i < count; i++) {
        const cx = (rand() * 2 - 1) * 12000, cz = (rand() * 2 - 1) * 12000, size = 250 + rand() * 450;
        const y = base + rand() * 150;
        const n = 5 + Math.floor(rand() * 6);
        for (let k = 0; k < n; k++) {
          const r = size * (0.35 + rand() * 0.4);
          const px = cx + (rand() * 2 - 1) * size * 0.7, pz = cz + (rand() * 2 - 1) * size * 0.7;
          const shade = 0.9 + rand() * 0.1;
          parts.push({ geo: puff, matrix: mat4.fromTRS([px, y + r * 0.35, pz], [0, 0, 0], [r * 2, r * 1.2, r * 2]), color: [shade, shade, shade * 1.02] });
        }
      }
      return parts.length ? geometry.merge(parts) : null;
    }
  }

  // Seven-segment runway designators. emit(distFromThreshold, lateral, length, width) in runway-end coordinates.
  function drawNumber(text, emit) {
    const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
    const H = 9, Wd = 3.6, t = 0.9, base = 48;
    [...text].forEach((ch, i) => {
      const cx = (i - (text.length - 1) / 2) * (Wd + 2.2);
      for (const sgm of SEG[ch]) {
        // digit coordinates: x across (right +), y along the runway (top of the digit = farther)
        const r = {
          a: [0, H, Wd, t], g: [0, H / 2, Wd, t], d: [0, 0, Wd, t],
          f: [-Wd / 2, H * 0.75, t, H / 2], b: [Wd / 2, H * 0.75, t, H / 2],
          e: [-Wd / 2, H * 0.25, t, H / 2], c: [Wd / 2, H * 0.25, t, H / 2],
        }[sgm];
        emit(base + r[1] - r[3] / 2, cx + r[0], r[3], r[2]);
      }
    });
  }

  FS.World = World;
  FS.noise = { fbm, hash };
})();
