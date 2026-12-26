// Moving map window (VFR-chart style, like X-Plane / ForeFlight): a shaded-relief base layer (hillshade from the
// terrain height grid + hypsometric land tint, sea with depth tint, lakes, forests, built-up areas) pre-rendered once
// per world to an offscreen canvas, plus vector overlays drawn per frame while the map is open: roads, towns, airports
// with true runway diagrams, VOR / NDB / ILS symbols, the aircraft (rotated to heading) with its track, range rings,
// scale bar, north arrow. Wheel = smooth zoom around the cursor, drag = pan, double-click = re-center on the aircraft.
const NM = 1852, FT = 3.281;
const BASE = 2048; // base-layer resolution for the whole world (~40 m / px)
const MIN_S = 0.0045, MAX_S = 0.45; // pixels per meter
const baseCache = new WeakMap();

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// hypsometric land tint (muted, chart-like): [height m, r, g, b]
const HYPSO = [[0, 198, 214, 172], [60, 204, 218, 174], [200, 222, 222, 178], [420, 228, 214, 166], [700, 214, 194, 152], [1000, 198, 176, 144], [1250, 196, 186, 172], [1450, 236, 236, 234]];

// Per-world painter: colour of the chart at a world point (hypsometric tint × hillshade, forest / built-up tints,
// sea with depth tint, lakes). detail = use the noise-detailed forest / urban masks (same as the terrain shader).
function makePainter(world) {
  if (world.overview) return world.overview.painter(world); // earth world: country overview + loaded tiles
  const b = world.bounds || { minX: -40960, maxX: 40960, minZ: -40960, maxZ: 40960 };
  const span = b.maxX - b.minX, spanZ = b.maxZ - b.minZ;
  // height grid: the generator's final coarse grid if present, else sample the height function on a coarse grid
  const gen = world.gen;
  let N, F;
  if (gen && gen.F && gen.F.length) { F = gen.F; N = Math.round(Math.sqrt(F.length)); }
  else {
    N = 513; F = new Float32Array(N * N);
    const hf = gen?.finalAt ? (x, z) => gen.finalAt(x, z) : (x, z) => (world.terrainHeight ? world.terrainHeight(x, z) : 0);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) F[i * N + j] = hf(b.minX + (j / (N - 1)) * span, b.minZ + (i / (N - 1)) * spanZ);
  }
  const cell = span / (N - 1);
  // hillshade per grid node: light from the north-west, 45° up, 1.8x vertical exaggeration
  const SH = new Float32Array(N * N);
  const lx = -0.5, ly = 0.7071, lz = -0.5, flat = ly, ex = 1.8 / (2 * cell);
  for (let i = 0; i < N; i++) {
    const iu = i > 0 ? i - 1 : 0, id = i < N - 1 ? i + 1 : N - 1;
    for (let j = 0; j < N; j++) {
      const jl = j > 0 ? j - 1 : 0, jr = j < N - 1 ? j + 1 : N - 1;
      const k = i * N + j;
      if (F[k] < 0) { SH[k] = 1; continue; }
      const nx = -(F[i * N + jr] - F[i * N + jl]) * ex, nz = -(F[id * N + j] - F[iu * N + j]) * ex;
      const il = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      const lam = (nx * lx + ly + nz * lz) * il / flat;
      SH[k] = Math.min(1.22, Math.max(0.5, 1 + (lam - 1) * 0.85));
    }
  }
  const lc = world.lc, LD = lc && lc.data && lc.data.length ? lc.data : null;
  const LN = LD ? Math.round(Math.sqrt(LD.length / 4)) : 0;
  const hasDetail = !!(lc && typeof lc.forest === 'function' && typeof lc.urban === 'function');
  const lakes = (world.lakes || []).filter((L) => L && isFinite(L.x) && isFinite(L.z) && isFinite(L.r));
  const ramp = new Uint8Array(2000 * 3); // hypsometric lookup per metre (0..1999)
  for (let h = 0; h < 2000; h++) {
    let q = 0;
    while (q < HYPSO.length - 2 && h > HYPSO[q + 1][0]) q++;
    const A = HYPSO[q], B = HYPSO[q + 1], t = Math.min(1, Math.max(0, (h - A[0]) / (B[0] - A[0])));
    for (let c = 0; c < 3; c++) ramp[h * 3 + c] = A[c + 1] + (B[c + 1] - A[c + 1]) * t;
  }
  // writes RGBA at D[o], returns 0 land / 1 sea / 2 lake
  const paint = (wx, wz, D, o, detail) => {
    let fx = ((wx - b.minX) / span) * (N - 1), fz = ((wz - b.minZ) / spanZ) * (N - 1);
    fx = fx < 0 ? 0 : fx > N - 1.001 ? N - 1.001 : fx;
    fz = fz < 0 ? 0 : fz > N - 1.001 ? N - 1.001 : fz;
    const j = fx | 0, i = fz | 0, tx = fx - j, tz = fz - i, k = i * N + j;
    const h0 = F[k] + (F[k + 1] - F[k]) * tx, h1 = F[k + N] + (F[k + N + 1] - F[k + N]) * tx;
    const h = h0 + (h1 - h0) * tz;
    for (let n = 0; n < lakes.length; n++) {
      const L = lakes[n], dx = wx - L.x, dz = wz - L.z, rr = L.r * 1.7;
      if (h < (L.level ?? 0) && dx * dx + dz * dz < rr * rr) { D[o] = 166; D[o + 1] = 205; D[o + 2] = 230; D[o + 3] = 255; return 2; }
    }
    if (h < 0) {
      const d = smooth(0, 120, -h);
      D[o] = 162 - 46 * d; D[o + 1] = 202 - 34 * d; D[o + 2] = 228 - 16 * d; D[o + 3] = 255;
      return 1;
    }
    const hi = h > 1999 ? 1999 : h | 0;
    let r = ramp[hi * 3], gg = ramp[hi * 3 + 1], bb = ramp[hi * 3 + 2];
    let f = 0, u = 0;
    if (detail && hasDetail) { f = lc.forest(wx, wz) * 0.72; u = lc.urban(wx, wz) * 0.85; }
    else if (LD) {
      let lfx = ((wx - b.minX) / span) * LN - 0.5, lfz = ((wz - b.minZ) / spanZ) * LN - 0.5;
      lfx = lfx < 0 ? 0 : lfx > LN - 1.001 ? LN - 1.001 : lfx;
      lfz = lfz < 0 ? 0 : lfz > LN - 1.001 ? LN - 1.001 : lfz;
      const lj = lfx | 0, li = lfz | 0, ltx = lfx - lj, ltz = lfz - li, lk = (li * LN + lj) * 4, LR = lk + LN * 4;
      const f0 = LD[lk] + (LD[lk + 4] - LD[lk]) * ltx, f1 = LD[LR] + (LD[LR + 4] - LD[LR]) * ltx;
      const u0 = LD[lk + 1] + (LD[lk + 5] - LD[lk + 1]) * ltx, u1 = LD[LR + 1] + (LD[LR + 5] - LD[LR + 1]) * ltx;
      const fv = (f0 + (f1 - f0) * ltz) * (1 / 255), uv = (u0 + (u1 - u0) * ltz) * (1 / 255);
      f = fv <= 0.32 ? 0 : smooth(0.32, 0.5, fv) * 0.72; u = uv <= 0.25 ? 0 : smooth(0.25, 0.55, uv) * 0.85;
    }
    // forest: muted green; built-up: chart yellow
    if (f > 0) { r += (146 - r) * f; gg += (184 - gg) * f; bb += (126 - bb) * f; }
    if (u > 0) { r += (240 - r) * u; gg += (216 - gg) * u; bb += (150 - bb) * u; }
    const s0 = SH[k] + (SH[k + 1] - SH[k]) * tx, s1 = SH[k + N] + (SH[k + N + 1] - SH[k + N]) * tx, sh = s0 + (s1 - s0) * tz;
    D[o] = r * sh; D[o + 1] = gg * sh; D[o + 2] = bb * sh; D[o + 3] = 255;
    return 0;
  };
  return { b, span, spanZ, paint, hasDetail };
}

// Time-sliced raster job: paints a w×h image of the world rectangle [x0,x1]×[z0,z1] into a canvas.
// job.step(ms) → true when finished (then job.canvas is complete); job.finish() completes it synchronously.
function rasterJob(painter, x0, z0, x1, z1, w, h, detail) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h), D = img.data, water = new Uint8Array(w * h);
  let Y = 0, busy = 0;
  const job = { canvas: c, x0, z0, x1, z1, w, h, done: false, ms: 0 };
  const row = (y) => {
    const wz = z0 + ((y + 0.5) / h) * (z1 - z0), dx = (x1 - x0) / w;
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) water[y * w + x] = painter.paint(x0 + (x + 0.5) * dx, wz, D, o, detail ? dx : 0);
  };
  job.step = (budget = 1e9) => {
    if (job.done) return true;
    const t1 = performance.now();
    while (Y < h && performance.now() - t1 < budget) for (let n = 0; n < 2 && Y < h; n++) row(Y++);
    if (Y >= h) {
      // shoreline: water pixels touching land get a darker blue edge
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const k = y * w + x;
        if (water[k] && (!water[k - 1] || !water[k + 1] || !water[k - w] || !water[k + w])) { const o = k * 4; D[o] = 104; D[o + 1] = 150; D[o + 2] = 192; }
      }
      g.putImageData(img, 0, 0);
      job.done = true;
    }
    busy += performance.now() - t1;
    job.ms = busy;
    return job.done;
  };
  job.finish = () => job.step();
  return job;
}

function buildBase(world) {
  if (baseCache.has(world)) return baseCache.get(world);
  const t0 = performance.now();
  const painter = makePainter(world), b = painter.b;
  const job = rasterJob(painter, b.minX, b.minZ, b.maxX, b.maxZ, BASE, Math.round(BASE * Math.min(1, painter.spanZ / painter.span)), false);
  job.painter = painter; job.minX = b.minX; job.minZ = b.minZ; job.span = painter.span; job.spanZ = painter.spanZ;
  job.setupMs = performance.now() - t0;
  baseCache.set(world, job);
  return job;
}

export class MapView {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.world = world;
    this.g = canvas.getContext('2d');
    this.scale = 0.012; // pixels per meter
    this.minS = world.overview ? 0.0003 : MIN_S; // earth world: zoom out until the whole country fits
    this.targetScale = this.scale;
    this.center = null; // null = follow aircraft
    this.trail = [];
    this.visible = false;
    this._anchor = null;
    this._off = [0, 0]; // view offset from the aircraft in follow mode
    try { this.base = buildBase(world); } catch (e) { console.warn('map base layer failed:', e); this.base = null; }
    this.bg = this.base?.canvas || null;
    // pre-render the base layer in the background (small slices between frames: it shares the main thread with the
    // sim, and 10 ms of every 16 cost a third of the frame rate for the first minute on a laptop)
    // (and not behind the loading screen, where it only makes the start slower)
    const slice = () => { if (document.getElementById('loading')?.classList.contains('hidden') === false) return void setTimeout(slice, 1000); try { if (this.base && !this.base.step(4)) setTimeout(slice, 40); } catch (e) { console.warn('map base layer failed:', e); this.base = null; } };
    if (this.base) setTimeout(slice, 0);
    // simplified road polylines (the scenery paths are sampled every ~15 m)
    this.roads = [];
    for (const p of world.roads?.paths || []) {
      const pts = p.pts || [];
      if (pts.length < 2) continue;
      const lo = pts.filter((q, i) => i % 6 === 0 || i === pts.length - 1);
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
      this.roads.push({ w: p.w || 8, bridge: !!p.bridge, pts, lo, x0, z0, x1, z1 });
    }
    // rivers (if the terrain generator traced any): polylines with per-point widths
    this.rivers = [];
    for (const R of world.gen?.rivers || []) {
      const pts = R && R.pts;
      if (!pts || pts.length < 2) continue;
      const ws = Array.isArray(R.w) ? R.w : null, w0 = typeof R.w === 'number' ? R.w : 12;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, wsum = 0;
      for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
      for (let i = 0; i < pts.length; i++) wsum += ws ? (ws[i] ?? w0) : w0;
      // split into a few chunks so the width can grow downstream
      const chunks = [], step = Math.max(2, Math.ceil(pts.length / 6));
      for (let i = 0; i < pts.length - 1; i += step) {
        const seg = pts.slice(i, Math.min(pts.length, i + step + 1));
        let ww = 0; for (let k = i; k < i + seg.length; k++) ww += ws ? (ws[k] ?? w0) : w0;
        chunks.push({ pts: seg, w: ww / seg.length });
      }
      this.rivers.push({ chunks, x0, z0, x1, z1, w: wsum / pts.length });
    }
    let drag = null;
    const shown = () => this.visible || this.canvas.offsetParent !== null;
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rc = canvas.getBoundingClientRect();
      const sx = e.clientX - rc.left, sy = e.clientY - rc.top;
      if (!this.center && !this._lastPos) return;
      // the point under the cursor stays put while the zoom animates; in follow mode the anchor is kept relative to
      // the aircraft (the map keeps following it), otherwise in world coordinates
      const ox = sx - rc.width / 2, oy = sy - rc.height / 2;
      if (this.center) this._anchor = { sx: ox, sy: oy, x: this.center[0] + ox / this.scale, z: this.center[1] + oy / this.scale };
      else this._anchor = { sx: ox, sy: oy, x: this._off[0] + ox / this.scale, z: this._off[1] + oy / this.scale, rel: true };
      this.targetScale = Math.min(MAX_S, Math.max(this.minS, this.targetScale * Math.exp(-Math.max(-300, Math.min(300, e.deltaY)) * 0.0018)));
    }, { passive: false });
    // click without dragging = destination (goto.js)
    canvas.addEventListener('click', (e) => {
      if (!this.onPick || !this._view || e.detail > 1 || !this._down || Math.hypot(e.clientX - this._down[0], e.clientY - this._down[1]) > 4) return;
      const rc = canvas.getBoundingClientRect();
      this.onPick(this._view[0] + (e.clientX - rc.left - rc.width / 2) / this.scale, this._view[1] + (e.clientY - rc.top - rc.height / 2) / this.scale, 22 / this.scale);
    });
    canvas.addEventListener('mousedown', (e) => { drag = { x: e.clientX, y: e.clientY }; this._down = [e.clientX, e.clientY]; });
    window.addEventListener('mouseup', () => (drag = null));
    window.addEventListener('mousemove', (e) => {
      if (!drag || !shown() || !this._lastPos) return;
      if (!this.center) this.center = [this._lastPos[0] + this._off[0], this._lastPos[1] + this._off[1]];
      this._anchor = null;
      this.center[0] -= (e.clientX - drag.x) / this.scale;
      this.center[1] -= (e.clientY - drag.y) / this.scale;
      drag = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('dblclick', () => { this.center = null; this._anchor = null; this._off = [0, 0]; });
  }

  // halo text (white outline) for labels on the light chart
  _text(txt, x, y, col = '#222', font = '11px "Segoe UI", system-ui, sans-serif', align = 'left') {
    const g = this.g;
    g.font = font; g.textAlign = align; g.lineJoin = 'round';
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.88)'; g.strokeText(txt, x, y);
    g.fillStyle = col; g.fillText(txt, x, y);
    g.textAlign = 'left';
  }

  // Queue a label block for decluttered placement at the end of the frame. lines: [[text, font, colour], ...];
  // anchors: candidate [x, y(baseline of the first line), align] positions, tried in order; pri ≥ 8 is always drawn.
  _lab(pri, lines, anchors) { this._q.push({ pri, lines, anchors, n: this._q.length }); }
  // keep labels off a symbol
  _reserve(x, y, r) { this._placed.push([x - r, y - r, x + r, y + r]); }
  _flushLabels(W, H) {
    const g = this.g, placed = this._placed;
    this._q.sort((a, b) => b.pri - a.pri || a.n - b.n);
    for (const L of this._q) {
      let w = 0;
      for (const [t, f] of L.lines) { g.font = f; w = Math.max(w, g.measureText(t).width); }
      const h = L.lines.length * 13;
      let pick = null;
      for (const [x, y, al] of L.anchors) {
        const x0 = al === 'center' ? x - w / 2 : al === 'right' ? x - w : x, y0 = y - 10;
        const r = [x0 - 2, y0 - 1, x0 + w + 2, y0 + h];
        if (r[2] < 0 || r[0] > W || r[3] < 0 || r[1] > H) continue;
        if (!placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) { pick = [x, y, al, r]; break; }
      }
      if (!pick && L.pri >= 8 && L.anchors.length) { const [x, y, al] = L.anchors[0]; const x0 = al === 'center' ? x - w / 2 : al === 'right' ? x - w : x; pick = [x, y, al, [x0, y - 10, x0 + w, y - 10 + h]]; }
      if (!pick) continue;
      placed.push(pick[3]);
      L.lines.forEach(([t, f, col], i) => this._text(t, pick[0], pick[1] + i * 13, col, f, pick[2]));
    }
    this._q = []; this._placed = [];
  }

  draw(fm, readouts, sys) {
    const c = this.canvas, g = this.g;
    this._q = []; this._placed = [];
    const W = c.clientWidth, H = c.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pos = [fm.pos[0], fm.pos[2]];
    this._lastPos = pos;
    if (!this.trail.length || Math.hypot(pos[0] - this.trail.at(-1)[0], pos[1] - this.trail.at(-1)[1]) > 60) {
      this.trail.push(pos);
      if (this.trail.length > 2000) this.trail.shift();
    }
    // earth world: zooming out stops once the whole country fits the window
    const cb = this.world.overview && this.base?.painter?.b;
    if (cb) {
      this.minS = Math.min(W / (cb.maxX - cb.minX), H / (cb.maxZ - cb.minZ)) * 0.96;
      if (this.targetScale < this.minS) this.targetScale = this.minS;
    }
    // smooth zoom toward the target scale, keeping the anchor point under the cursor
    const A = this._anchor;
    if (Math.abs(this.targetScale - this.scale) > this.scale * 0.002) {
      const now = performance.now(), dt = this._tz ? Math.min(0.25, (now - this._tz) / 1000) : 0.016;
      this._tz = now;
      this.scale *= Math.pow(this.targetScale / this.scale, 1 - Math.exp(-dt * 14));
    } else { this.scale = this.targetScale; this._tz = 0; this._anchor = null; }
    if (A) {
      const nx = A.x - A.sx / this.scale, nz = A.z - A.sy / this.scale;
      if (A.rel && !this.center) this._off = [nx, nz];
      else if (!A.rel && this.center) this.center = [nx, nz];
    }
    this._view = this.center || [pos[0] + this._off[0], pos[1] + this._off[1]];
    if (cb && pos[0] > cb.minX && pos[0] < cb.maxX && pos[1] > cb.minZ && pos[1] < cb.maxZ) {
      // keep the view on the charted area (centred when it is smaller than the window)
      const lim = (v, a, b, half) => (half * 2 >= b - a ? (a + b) / 2 : Math.min(b - half, Math.max(a + half, v)));
      const vx = lim(this._view[0], cb.minX, cb.maxX, W / 2 / this.scale), vz = lim(this._view[1], cb.minZ, cb.maxZ, H / 2 / this.scale);
      if (vx !== this._view[0] || vz !== this._view[1]) {
        if (this.center) this.center = [vx, vz]; else this._off = [vx - pos[0], vz - pos[1]];
        this._view = [vx, vz];
      }
    }
    const cen = this._view, s = this.scale;
    const P = (x, z) => [W / 2 + (x - cen[0]) * s, H / 2 + (z - cen[1]) * s];
    const vx0 = cen[0] - W / 2 / s, vx1 = cen[0] + W / 2 / s, vz0 = cen[1] - H / 2 / s, vz1 = cen[1] + H / 2 / s;
    const on = (x, y, m = 60) => x > -m && y > -m && x < W + m && y < H + m;
    const SANS = '"Segoe UI", system-ui, sans-serif';

    // ---- base layer
    g.fillStyle = this.world.overview ? 'rgb(150,194,224)' : '#74a8cc';
    g.fillRect(0, 0, W, H);
    const B = this.base;
    if (B && !B.done) { try { B.finish(); } catch (e) { this.base = null; } }
    // draw a raster job's image cropped to the view
    const blit = (J) => {
      const k = J.w / (J.x1 - J.x0), kz = J.h / (J.z1 - J.z0);
      const sx0 = (vx0 - J.x0) * k, sy0 = (vz0 - J.z0) * kz, sx1 = (vx1 - J.x0) * k, sy1 = (vz1 - J.z0) * kz;
      const cx0 = Math.max(0, sx0), cy0 = Math.max(0, sy0), cx1 = Math.min(J.w, sx1), cy1 = Math.min(J.h, sy1);
      if (cx1 <= cx0 || cy1 <= cy0) return;
      const dx0 = ((cx0 - sx0) / (sx1 - sx0)) * W, dy0 = ((cy0 - sy0) / (sy1 - sy0)) * H;
      const dx1 = ((cx1 - sx0) / (sx1 - sx0)) * W, dy1 = ((cy1 - sy0) / (sy1 - sy0)) * H;
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(J.canvas, cx0, cy0, cx1 - cx0, cy1 - cy0, dx0, dy0, dx1 - dx0, dy1 - dy0);
    };
    if (B && B.done) {
      blit(B);
      // zoomed in: a sharper detail raster of the area around the view (noise-detailed forest / town edges),
      // rebuilt in small time slices when the view leaves it or the zoom changes a lot
      if (s > (B.painter.detailS ?? 0.03) && B.painter.hasDetail) {
        const dk = B.painter.detailKey?.();
        if (dk !== this._detailKey) { this._detailKey = dk; this._stale = this._detail; this._detail = null; this._pending = null; }
        const tm = Math.max(4, 2.4 / s);
        const D = this._detail, ok = (J) => J && J.x0 <= vx0 && J.x1 >= vx1 && J.z0 <= vz0 && J.z1 >= vz1 && J.tm < tm * 1.7 && J.tm > tm * 0.55;
        if (!ok(D) && !ok(this._pending)) {
          const mx = (vx1 - vx0) * 0.45, mz = (vz1 - vz0) * 0.45;
          const x0 = vx0 - mx, x1 = vx1 + mx, z0 = vz0 - mz, z1 = vz1 + mz;
          const w = Math.min(1400, Math.round((x1 - x0) / tm)), h = Math.min(1400, Math.round((z1 - z0) / tm));
          const J = (this._pending = rasterJob(B.painter, x0, z0, x1, z1, w, h, true));
          J.tm = (x1 - x0) / w;
          const pump = () => {
            if (this._pending !== J) return;
            try { if (J.step(8)) { this._detail = J; this._pending = this._stale = null; } else setTimeout(pump, 12); } catch (e) { console.warn('map detail:', e); this._pending = null; B.painter.hasDetail = false; }
          };
          setTimeout(pump, 30);
        }
        if (this._pending) {
          try { if (this._pending.step(8)) { this._detail = this._pending; this._pending = this._stale = null; } } catch (e) { console.warn('map detail:', e); this._pending = null; B.painter.hasDetail = false; }
        }
        const DJ = this._detail || this._stale; // keep the old raster on screen while new tiles are drawn in
        if (DJ && DJ.tm < 1 / s * 6) blit(DJ);
      } else this._pending = null;
    }

    // ---- rivers
    g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = '#7fb0d6';
    for (const R of this.rivers) {
      if (R.x1 < vx0 - 200 || R.x0 > vx1 + 200 || R.z1 < vz0 - 200 || R.z0 > vz1 + 200) continue;
      for (const ch of R.chunks) {
        g.lineWidth = Math.max(s < 0.008 ? 0.9 : 1.3, Math.min(40, ch.w * s));
        g.beginPath();
        const st = s < 0.02 ? 2 : 1, n = ch.pts.length;
        for (let i = 0; i < n; i += st) { const [x, y] = P(ch.pts[i][0], ch.pts[i][1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
        if ((n - 1) % st) { const q = ch.pts[n - 1], [x, y] = P(q[0], q[1]); g.lineTo(x, y); }
        g.stroke();
      }
    }

    // ---- roads
    const hiRoad = s > 0.06;
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const pass of [0, 1]) {
      for (const r of this.roads) {
        if (r.x1 < vx0 || r.x0 > vx1 || r.z1 < vz0 || r.z0 > vz1) continue;
        const w = Math.max(1.3, Math.min(9, r.w * s));
        if (pass === 0) { g.strokeStyle = r.bridge ? 'rgba(40,40,40,0.75)' : 'rgba(150,70,50,0.55)'; g.lineWidth = w + (s > 0.02 ? 2 : 1); }
        else { g.strokeStyle = s > 0.02 ? '#f4ead2' : '#c0705a'; g.lineWidth = s > 0.02 ? w : Math.max(0.8, w - 0.5); if (s <= 0.02) continue; }
        g.beginPath();
        const pts = hiRoad ? r.pts : r.lo;
        for (let i = 0; i < pts.length; i++) { const [x, y] = P(pts[i][0], pts[i][1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }
    }
    g.lineCap = 'butt';

    // ---- lakes / towns labels
    for (const L of this.world.lakes || []) {
      if (!L.name || s < 0.01) continue;
      const [x, y] = P(L.x, L.z);
      if (on(x, y)) this._lab(3, [[L.name, `italic 11px ${SANS}`, '#2d5f8a']], [[x, y + 4, 'center'], [x, y + 18, 'center']]);
    }
    for (const t of this.world.towns || []) {
      if (!t || !t.name) continue;
      const big = t.kind === 'city' || (t.r || 0) > 1500, mid = t.kind === 'town' || (t.r || 0) > 1000;
      if (!big && !mid && s < 0.009) continue;
      const [x, y] = P(t.x, t.z);
      if (!on(x, y, 100)) continue;
      const fs = big ? 14 : mid ? 12.5 : 11;
      this._lab(big ? 7 : mid ? 5.5 : 4.5, [[big ? t.name.toUpperCase() : t.name, `${big ? '600 ' : ''}${fs}px ${SANS}`, '#3b342a']], [[x, y + 4, 'center'], [x, y + 18, 'center'], [x, y - 10, 'center']]);
    }

    // ---- other aircraft: symbol, height above / below in hundreds of feet
    for (const t of this.traffic?.() || []) {
      const [x, y] = P(t.pos.x, t.pos.z); if (!on(x, y)) continue;
      const a = t.yaw, c1 = Math.cos(a), s1 = Math.sin(a), dh = Math.round((t.pos.y - fm.pos[1]) * 0.0328084);
      g.fillStyle = t.player ? '#0b6fc2' : '#1b2733'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); // blue = another player
      [[0, -8], [6, 7], [0, 4], [-6, 7]].forEach(([u, v], i) => g[i ? 'lineTo' : 'moveTo'](x + u * c1 - v * s1, y + u * s1 + v * c1));
      g.closePath(); g.stroke(); g.fill();
      if (t.player) { this._reserve?.(x, y, 9); this._lab(12, [[t.call, `700 13px ${SANS}`, '#0b5aa0'], [` ${dh >= 0 ? '+' : '−'}${String(Math.abs(dh)).padStart(2, '0')}`, `600 10.5px ${SANS}`, '#0b5aa0']], [[x + 12, y + 4, 'left'], [x - 12, y + 4, 'right'], [x, y - 13, 'center'], [x, y + 22, 'center']]); }
      else if (s > 0.004) this._lab(6, [[`${t.call} ${dh >= 0 ? '+' : '−'}${String(Math.abs(dh)).padStart(2, '0')}`, `600 10.5px ${SANS}`, '#1b2733']], [[x + 11, y + 4, 'left'], [x - 11, y + 4, 'right']]);
    }

    // ---- range rings around the aircraft
    const [ax, ay] = P(pos[0], pos[1]);
    g.setLineDash([4, 4]);
    for (const r of [5, 10, 20, 40, 80, 160]) {
      const rp = r * NM * s;
      if (rp < 40 || rp > Math.max(W, H) * 1.2) continue;
      g.lineWidth = 1; g.strokeStyle = 'rgba(30,40,60,0.3)';
      g.beginPath(); g.arc(ax, ay, rp, 0, Math.PI * 2); g.stroke();
      this._lab(1, [[r + ' NM', `10px ${SANS}`, 'rgba(30,40,60,0.75)']], [[ax + rp * 0.707 + 3, ay - rp * 0.707, 'left'], [ax - rp * 0.707 - 3, ay + rp * 0.707 + 8, 'right']]);
    }
    g.setLineDash([]);

    // ---- navaids
    const NAV_BLUE = '#1f5aa0', NDB_COL = '#8b3a6e', ILS_COL = '#3f4d63';
    for (const n of this.world.navaids || []) {
      if (!n || !isFinite(n.x) || !isFinite(n.z) || n.type === 'DME') continue;
      if (n.type === 'ILS') {
        if (n.course == null || s < 0.0035) continue;
        const crs = (n.course * Math.PI) / 180, len = Math.max(36, Math.min(5 * NM * s, 160)), hw = len * 0.075;
        const th = n.threshold || [n.x, 0, n.z];
        const [tx, ty] = P(th[0], th[2]);
        const ux = -Math.sin(crs), uy = Math.cos(crs); // outbound (away from the runway), screen space
        const bx = tx + ux * len, by = ty + uy * len, px = -uy * hw, py = ux * hw;
        if (!on(tx, ty, len + 50)) continue;
        const mx = tx + ux * len * 0.82, my = ty + uy * len * 0.82;
        g.lineWidth = 1; g.strokeStyle = ILS_COL;
        g.fillStyle = 'rgba(63,77,99,0.3)';
        g.beginPath(); g.moveTo(tx, ty); g.lineTo(bx + px, by + py); g.lineTo(mx, my); g.closePath(); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(tx, ty); g.lineTo(bx - px, by - py); g.lineTo(mx, my); g.closePath(); g.stroke();
        if (s > 0.009) {
          const lab = `${n.id || 'ILS'} ${isFinite(n.freq) ? n.freq.toFixed(2) : ''}  ${String(Math.round(n.course) % 360 || 360).padStart(3, '0')}°`;
          this._lab(4, [[lab, `10px ${SANS}`, ILS_COL]], [[bx + ux * 8, by + uy * 8 + 4, ux < -0.3 ? 'right' : ux > 0.3 ? 'left' : 'center'], [mx - uy * 14, my + ux * 14 + 4, 'center'], [mx + uy * 14, my - ux * 14 + 4, 'center']]);
        }
        continue;
      }
      const [x, y] = P(n.x, n.z);
      if (!on(x, y)) continue;
      const fq = isFinite(n.freq) ? (n.type === 'NDB' ? String(n.freq) : n.freq.toFixed(2)) : '';
      if (s < 0.0035) continue; // country view: airports and cities only
      if (n.type === 'NDB') {
        g.fillStyle = NDB_COL;
        for (const [rad, cnt] of [[4.5, 10], [7.5, 16], [10.5, 22]]) for (let i = 0; i < cnt; i++) {
          const a = (i / cnt) * Math.PI * 2;
          g.beginPath(); g.arc(x + Math.cos(a) * rad, y + Math.sin(a) * rad, 0.9, 0, Math.PI * 2); g.fill();
        }
        g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill();
        this._reserve(x, y, 9);
        if (s > 0.0075) this._lab(5, [[`${n.id} ${fq}`, `600 10.5px ${SANS}`, NDB_COL]], [[x + 14, y + 4, 'left'], [x - 14, y + 4, 'right'], [x, y + 24, 'center'], [x, y - 16, 'center']]);
        continue;
      }
      // VOR / VORDME: compass rose + hexagon (+ box for DME)
      g.strokeStyle = NAV_BLUE; g.fillStyle = NAV_BLUE; g.lineWidth = 1.4;
      if (s > 0.007) {
        const R = 34;
        g.lineWidth = 0.9; g.strokeStyle = 'rgba(31,90,160,0.7)';
        g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.stroke();
        g.beginPath();
        for (let d = 0; d < 360; d += 10) {
          const a = (d * Math.PI) / 180, l = d % 30 === 0 ? 6 : 3;
          g.moveTo(x + Math.sin(a) * R, y - Math.cos(a) * R); g.lineTo(x + Math.sin(a) * (R - l), y - Math.cos(a) * (R - l));
        }
        g.stroke();
        g.beginPath(); g.moveTo(x, y - R); g.lineTo(x - 3, y - R + 7); g.lineTo(x + 3, y - R + 7); g.closePath(); g.fill();
        g.lineWidth = 1.4; g.strokeStyle = NAV_BLUE;
      }
      g.beginPath();
      for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI * 2; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * 6.5, y + Math.sin(a) * 6.5); }
      g.stroke();
      if (n.type !== 'VOR') g.strokeRect(x - 8, y - 8, 16, 16);
      g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill();
      const lx = x + (s > 0.007 ? 38 : 12), ly = y - 6;
      if (s > 0.0075) {
        this._lab(6, [[`${n.name ? n.name.toUpperCase() + ' ' : ''}${fq}`, `600 10.5px ${SANS}`, NAV_BLUE], [`${n.id}${n.type !== 'VOR' ? ' · DME' : ''}`, `10px ${SANS}`, NAV_BLUE]],
          [[lx, ly, 'left'], [x - 38, ly, 'right'], [x, y - 44, 'center'], [x, y + 50, 'center'], [x + 12, y + 18, 'left']]);
      } else this._lab(6, [[n.id || '', `600 10px ${SANS}`, NAV_BLUE]], [[x + 10, y - 6, 'left'], [x - 10, y - 6, 'right'], [x, y + 20, 'center']]);
      this._reserve(x, y, 8);
    }

    // ---- airports
    const APT = '#1f4f8f';
    for (const a of this.world.airports || []) {
      if (!a || !isFinite(a.x) || !isFinite(a.z)) continue;
      const [x, y] = P(a.x, a.z);
      if (!on(x, y, 250)) continue;
      const rws = (a.runways || []).filter((r) => r && isFinite(r.heading) && isFinite(r.length));
      let maxL = 0;
      for (const r of rws) maxL = Math.max(maxL, r.length);
      const trueSize = maxL * s > 34;
      const rwEnds = (r) => {
        const h = (r.heading * Math.PI) / 180, dx = (Math.sin(h) * r.length) / 2, dz = (-Math.cos(h) * r.length) / 2;
        const cx = r.cx ?? a.x, cz = r.cz ?? a.z;
        return { h, dx, dz, cx, cz };
      };
      if (trueSize) {
        // aprons / taxiways (layout rectangles, if the world exposes them), then runways at true size
        g.fillStyle = 'rgba(150,148,142,0.85)';
        for (const p of a._paved || []) {
          if (!p || p.kind === 'runway' || !isFinite(p.cx) || !isFinite(p.length)) continue;
          g.save(); const [px, py] = P(p.cx, p.cz); g.translate(px, py); g.rotate(((p.heading || 0) * Math.PI) / 180);
          g.fillRect((-(p.width || 10) * s) / 2, (-p.length * s) / 2, Math.max(1, (p.width || 10) * s), p.length * s);
          g.restore();
        }
        for (const r of rws) {
          const { h, cx, cz } = rwEnds(r);
          const [px, py] = P(cx, cz), w = Math.max(3, (r.width || 30) * s), L = r.length * s;
          g.save(); g.translate(px, py); g.rotate(h);
          g.fillStyle = r.surface === 'grass' ? '#7f9e5c' : '#3d4146';
          g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1;
          g.fillRect(-w / 2, -L / 2, w, L); g.strokeRect(-w / 2, -L / 2, w, L);
          if (r.surface !== 'grass' && w > 5) {
            g.setLineDash([Math.max(3, 30 * s), Math.max(3, 20 * s)]); g.strokeStyle = 'rgba(255,255,255,0.85)';
            g.beginPath(); g.moveTo(0, -L / 2 + w); g.lineTo(0, L / 2 - w); g.stroke(); g.setLineDash([]);
          }
          g.restore();
          // end idents: ends[0] is the threshold at the low-heading end (landing toward +heading)
          if (r.ends && r.ends.length === 2) {
            const sx = Math.sin(h), sy = -Math.cos(h), off = L / 2 + 10;
            this._lab(7.5, [[String(r.ends[0]), `600 10.5px ${SANS}`, '#1d232b']], [[px - sx * off, py - sy * off + 4, 'center']]);
            this._lab(7.5, [[String(r.ends[1]), `600 10.5px ${SANS}`, '#1d232b']], [[px + sx * off, py + sy * off + 4, 'center']]);
          }
        }
      } else {
        // chart symbol: circle with the runway layout inside (scaled to fit)
        const wide = s < 0.0035, major = a.type === 'large_airport';
        if (wide && !major && s < 0.0012) continue;
        const R = wide ? 6 : 11;
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.strokeStyle = APT; g.lineWidth = 1.8;
        g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill(); g.stroke();
        const k = maxL > 0 ? (R * 1.5) / maxL : 0;
        g.lineCap = 'butt';
        for (const r of rws) {
          const { dx, dz, cx, cz } = rwEnds(r);
          const ox = x + (cx - a.x) * k, oy = y + (cz - a.z) * k;
          g.strokeStyle = r.surface === 'grass' ? '#5c8a3c' : APT; g.lineWidth = wide ? 1.6 : 3;
          g.beginPath(); g.moveTo(ox - dx * k, oy - dz * k); g.lineTo(ox + dx * k, oy + dz * k); g.stroke();
        }
      }
      // label
      const lx = trueSize ? x : x + 15, ly = trueSize ? y - Math.min(maxL * s * 0.5, 120) - 26 : y - 6;
      const al = trueSize ? 'center' : 'left';
      const elev = isFinite(a.elev) ? `${Math.round(a.elev * FT)} ft` : '';
      const longest = maxL ? `${Math.round((maxL * FT) / 100)}` : '';
      if (s > 0.0075) {
        const ln = [[`${a.id || ''}  ${elev}${longest ? '  ' + longest : ''}`, `10.5px ${SANS}`, APT]];
        if (a.name) ln.unshift([a.name, `600 11.5px ${SANS}`, APT]);
        const hl = Math.min(maxL * s * 0.5, 120), alts = trueSize ? [[lx, ly, al], [x, y + hl + 30, 'center'], [x + hl + 16, y - 4, 'left'], [x - hl - 16, y - 4, 'right']] : [[x + 15, y - 6, 'left'], [x - 15, y - 6, 'right'], [x, y + 26, 'center'], [x, y - 32, 'center']];
        this._lab(8.5, ln, alts);
      } else this._lab(s < 0.0035 ? (a.type === 'large_airport' ? 7.8 : 5) : 8.5, [[a.id || '', `600 10.5px ${SANS}`, APT]], [[x + 14, y - 4, 'left'], [x - 14, y - 4, 'right'], [x, y + 24, 'center']]);
      if (!trueSize) this._reserve(x, y, 12);
    }

    // ---- flown track
    if (this.trail.length) {
      g.strokeStyle = 'rgba(200,30,120,0.85)'; g.lineWidth = 2; g.lineJoin = 'round';
      g.beginPath();
      this.trail.forEach((p, i) => { const [x, y] = P(p[0], p[1]); g[i ? 'lineTo' : 'moveTo'](x, y); });
      g.lineTo(ax, ay);
      g.stroke();
    }
    // ---- destination (goto.js): line + pin
    const D = this.dest?.();
    if (D) {
      const [ax, ay] = P(pos[0], pos[1]), [tx, ty] = P(D.x, D.z);
      g.setLineDash([8, 6]); g.strokeStyle = 'rgba(20,110,200,0.9)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(ax, ay); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#146ec8'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.arc(tx, ty - 13, 7, Math.PI * 0.85, Math.PI * 2.15); g.lineTo(tx, ty); g.closePath(); g.fill(); g.stroke();
      if (D.kind !== 'Havalimanı' && D.kind !== 'Şehir') this._lab(10, [[D.name, '600 12px "Segoe UI", system-ui, sans-serif', '#0d4d8c']], [[tx + 12, ty - 10, 'left'], [tx - 12, ty - 10, 'right']]);
    }
    // ---- extra overlay from subclasses (tactical layer), then the decluttered labels
    if (this.overlay) { try { this.overlay(g, P, W, H, pos, s); } catch (e) { console.warn('map overlay:', e); } }
    this._reserve(ax, ay, 14);
    this._flushLabels(W, H);

    // ---- aircraft
    const hdg = Math.atan2(fm.forward[0], -fm.forward[2]);
    // short heading vector (1 minute at current ground speed, at least 25 px)
    const gsm = (readouts?.gs || 0) * NM / 60, vl = Math.max(25, gsm * s);
    g.strokeStyle = 'rgba(20,30,45,0.7)'; g.lineWidth = 1.2; g.setLineDash([5, 4]);
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + Math.sin(hdg) * vl, ay - Math.cos(hdg) * vl); g.stroke(); g.setLineDash([]);
    g.save();
    g.translate(ax, ay);
    g.rotate(hdg);
    g.fillStyle = '#14263d'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(0, -13); g.lineTo(2, -9.5); g.lineTo(2, -4.5); g.lineTo(13, 0.5); g.lineTo(13, 3); g.lineTo(2, 1.5); g.lineTo(1.5, 8.5);
    g.lineTo(5.5, 11); g.lineTo(5.5, 13); g.lineTo(0, 12); g.lineTo(-5.5, 13); g.lineTo(-5.5, 11); g.lineTo(-1.5, 8.5); g.lineTo(-2, 1.5);
    g.lineTo(-13, 3); g.lineTo(-13, 0.5); g.lineTo(-2, -4.5); g.lineTo(-2, -9.5); g.closePath();
    g.stroke(); g.fill();
    g.restore();

    // ---- north arrow (top right)
    {
      const nx = W - 22, ny = 30;
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(nx, ny, 15, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(30,40,55,0.5)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = '#1d2632';
      g.beginPath(); g.moveTo(nx, ny - 11); g.lineTo(nx + 5, ny + 4); g.lineTo(nx, ny + 1); g.lineTo(nx - 5, ny + 4); g.closePath(); g.fill();
      g.font = `600 9px ${SANS}`; g.textAlign = 'center'; g.fillText('N', nx, ny + 12); g.textAlign = 'left';
    }

    // ---- scale bar (bottom right): a round number of NM, km tick beneath
    {
      const target = 110 / s / NM, steps = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];
      let nm = steps[0];
      for (const st of steps) if (st <= target) nm = st;
      const L = nm * NM * s, x1 = W - 16, x0 = x1 - L, y0 = H - 24;
      const kmSteps = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
      let km = kmSteps[0];
      for (const st of kmSteps) if (st * 1000 * s <= L + 0.5) km = st;
      const Lk = km * 1000 * s;
      g.fillStyle = 'rgba(255,255,255,0.82)'; g.fillRect(x0 - 8, y0 - 18, L + 16, 34);
      g.fillStyle = '#1d2632';
      g.fillRect(x0, y0, L, 2.5);
      g.fillRect(x0, y0 - 5, 1.5, 7.5); g.fillRect(x1 - 1.5, y0 - 5, 1.5, 7.5);
      g.fillRect(x1 - Lk, y0 + 2.5, 1.5, 5); g.fillRect(x1 - 1.5, y0 + 2.5, 1.5, 5);
      g.font = `600 10px ${SANS}`; g.textAlign = 'right';
      g.fillText(`${nm} NM`, x1, y0 - 6);
      g.font = `9.5px ${SANS}`; g.fillText(`${km} km`, x1 - 4, y0 + 13);
      g.textAlign = 'left';
    }

    // ---- info box (bottom left)
    const r = readouts || {};
    const hasGps = r.gps && r.gps.dist != null;
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.fillRect(8, H - (hasGps ? 50 : 32), 292, hasGps ? 42 : 24);
    g.fillStyle = '#16202c';
    g.font = '12px Consolas, "Courier New", monospace';
    g.fillText(`HDG ${String(Math.round(r.heading || 0) % 360).padStart(3, '0')}  ALT ${Math.round(r.altitude || 0)} ft  GS ${Math.round(r.gs || 0)} kt`, 16, H - (hasGps ? 34 : 16));
    if (hasGps) g.fillText(`→ ${r.gps.id}  ${r.gps.dist.toFixed(1)} nm  brg ${String(Math.round(r.gps.brg)).padStart(3, '0')}°`, 16, H - 16);
  }
}
