// Livery painting: side-view decal atlas (stripes, registration, seams), per-pixel fuselage paint with window
// cut-outs (alpha), interior upholstery map, glass mask, wing livery.
import { clamp, smoothstep, sdPolygon, roundRect } from './geom.js';

export const REG = 'TC-TEN';
export const NAVY = '#1c2b57', RED = '#a8232c', GOLD = '#c79a3a';

// Side atlas: z/y extents of the side-view projection.
export const ATLAS = { z0: -2.6, z1: 6.1, y0: -1.4, y1: 1.55 };
const AL = ATLAS.z1 - ATLAS.z0, AH = ATLAS.y1 - ATLAS.y0;

// Atlas UV for a body point; left side (x<0) → top half, right side → bottom half.
export function atlasUV(x, y, z, side = x < 0 ? -1 : 1) {
  const vh = (y - ATLAS.y0) / AH;
  if (side < 0) return [(z - ATLAS.z0) / AL, 0.5 + 0.5 * vh];
  return [(ATLAS.z1 - z) / AL, 0.5 * vh];
}

// ---- Window geometry (shared by painter / glass / interior) ----
// side windows in side-view (z, y); only on the side faces (|t| in side range)
const SIDE_WINDOWS = [
  [[-0.74, 0.4], [-0.74, 0.46], [-0.52, 0.79], [0.37, 0.79], [0.37, 0.4]], // door window
  [[0.47, 0.785], [1.16, 0.765], [1.52, 0.60], [1.38, 0.4], [0.47, 0.4]], // rear side window
];
// windshield & rear window: (z, |x|) top view + angular limit
export function windowSD(z, x, y, t, hw) {
  // t: angle from top centre (0..π), hw: half width of the section
  const ta = Math.abs(t);
  let best = 1;
  // windshield
  {
    const zf = -1.115 + 0.12 * (Math.abs(x) / 0.5) ** 2;
    const dz = Math.max(zf - z, z - -0.475);
    const dt = (ta - 0.93) * hw;
    best = Math.min(best, Math.max(dz, dt));
  }
  // rear window
  {
    const dz = Math.max(1.31 - z, z - 1.97);
    const dt = (ta - 0.78) * hw;
    best = Math.min(best, Math.max(dz, dt));
  }
  // side windows: only on side faces
  if (ta > 0.9 && ta < 2.2) {
    const dtS = Math.max((1.0 - ta) * hw, (ta - 2.0) * hw);
    for (const poly of SIDE_WINDOWS) best = Math.min(best, Math.max(sdPolygon(z, y, poly), dtS));
  }
  return best; // < 0 inside a window
}

// ---- Side decal atlas ----
export function makeAtlas(W, H) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#efefec';
  ctx.fillRect(0, 0, W, H);
  const Hh = H / 2;
  for (const side of [-1, 1]) {
    const P = (z, y) => [side < 0 ? ((z - ATLAS.z0) / AL) * W : ((ATLAS.z1 - z) / AL) * W, (side < 0 ? 0 : Hh) + ((ATLAS.y1 - y) / AH) * Hh];
    const sx = W / AL, sy = Hh / AH; // px per m
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, side < 0 ? 0 : Hh, W, Hh);
    ctx.clip();
    const path = (pts) => {
      ctx.beginPath();
      pts.forEach(([z, y], i) => { const [px, py] = P(z, y); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    };
    const curve = (upper, lower) => {
      // smooth band: upper edge points then lower edge reversed, with quadratic smoothing
      const pts = [...upper, ...lower.slice().reverse()];
      ctx.beginPath();
      const p0 = P(...pts[0]);
      ctx.moveTo(p0[0], p0[1]);
      for (let i = 1; i < upper.length; i++) {
        const a = P(...upper[i - 1]), b = P(...upper[i]);
        ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      }
      const ue = P(...upper[upper.length - 1]);
      ctx.lineTo(ue[0], ue[1]);
      const lw = lower.slice().reverse();
      const l0 = P(...lw[0]);
      ctx.lineTo(l0[0], l0[1]);
      for (let i = 1; i < lw.length; i++) {
        const a = P(...lw[i - 1]), b = P(...lw[i]);
        ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      }
      const le = P(...lw[lw.length - 1]);
      ctx.lineTo(le[0], le[1]);
      ctx.closePath();
    };
    // main navy sweep: along lower fuselage, rising onto the fin
    const up = [[-2.3, -0.12], [-1.2, -0.16], [0.4, -0.18], [2.2, -0.15], [3.6, -0.06], [4.5, 0.18], [5.1, 0.7], [5.5, 1.2], [5.7, 1.6]];
    const lo = [[-2.3, -0.27], [-1.2, -0.31], [0.4, -0.33], [2.2, -0.29], [3.6, -0.21], [4.7, 0.05], [5.4, 0.62], [5.8, 1.1], [6.1, 1.5]];
    ctx.fillStyle = NAVY;
    curve(up, lo);
    ctx.fill();
    // red pinstripe above
    const up2 = up.map(([z, y]) => [z - 0.02, y + 0.075]), lo2 = up.map(([z, y]) => [z - 0.01, y + 0.04]);
    ctx.fillStyle = RED;
    curve(up2, lo2);
    ctx.fill();
    // gold hairline below
    const up3 = lo.map(([z, y]) => [z, y - 0.025]), lo3 = lo.map(([z, y]) => [z + 0.01, y - 0.045]);
    ctx.fillStyle = GOLD;
    curve(up3, lo3);
    ctx.fill();
    // fin swoosh (Cessna-style) high on the fin
    ctx.fillStyle = NAVY;
    path([[4.75, 0.95], [5.05, 1.22], [5.55, 1.32], [5.3, 1.12], [4.95, 0.95]]);
    ctx.fill();
    // registration on the aft fuselage
    ctx.fillStyle = '#16213f';
    const hText = 0.23 * sy;
    ctx.font = `bold ${hText}px Arial, Helvetica, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const [tx, ty] = P(3.05, 0.075);
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(sx / sy * 0.95, 1);
    ctx.fillText(REG, 0, 0);
    ctx.restore();
    // small model text on the cowl
    ctx.font = `italic bold ${0.07 * sy}px Arial`;
    ctx.fillStyle = NAVY;
    const [cx, cy] = P(-1.45, 0.12);
    ctx.save(); ctx.translate(cx, cy); ctx.scale(sx / sy, 1); ctx.fillText('Skyhawk SP', 0, 0); ctx.restore();
    // seams: door, baggage door, cowl, oil door, inspection panels
    ctx.strokeStyle = 'rgba(60,62,66,0.55)';
    ctx.lineWidth = Math.max(1, 0.004 * sx);
    const rr = 0.06;
    const seam = (pts) => { path(pts); ctx.closePath(); ctx.stroke(); };
    // door outline
    ctx.beginPath();
    {
      const pts = [[-0.98, -0.47], [-0.98, 0.28], [-0.53, 0.80], [0.405, 0.80], [0.405, -0.47]];
      pts.forEach(([z, y], i) => { const [px, py] = P(z, y); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
      ctx.closePath();
      ctx.stroke();
    }
    if (side < 0) seam([[1.48, -0.30], [1.48, 0.12], [1.98, 0.12], [1.98, -0.30]]);
    // cowl rear seam (firewall) and cowl split line
    path([[-1.17, -0.62], [-1.17, 0.40]]); ctx.stroke();
    path([[-2.05, -0.05], [-1.17, -0.03]]); ctx.stroke();
    // tail cone frame lines + rivets
    ctx.strokeStyle = 'rgba(70,72,76,0.25)';
    for (const z of [2.1, 3.0, 3.9, 4.7]) { path([[z, -0.45], [z, 0.7]]); ctx.stroke(); }
    ctx.fillStyle = 'rgba(70,72,76,0.18)';
    for (let z = 1.5; z < 5.4; z += 0.045) {
      for (const y of [-0.2, 0.25]) { const [px, py] = P(z, y + (z - 1.5) * (y < 0 ? 0.0 : -0.05)); ctx.fillRect(px, py, 1.4, 1.4); }
    }
    // exhaust soot on the lower cowl (right side only: exhaust exits right/lower)
    if (side > 0) {
      const [ex, ey] = P(-1.25, -0.55);
      const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, 0.6 * sx);
      g.addColorStop(0, 'rgba(40,36,30,0.35)');
      g.addColorStop(1, 'rgba(40,36,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(ex - 0.2 * sx, ey - 0.3 * sy, 1.2 * sx, 0.5 * sy);
    }
    void rr;
    ctx.restore();
  }
  return cv;
}

// ---- Fuselage per-pixel paint ----
// sec(z) → {top, bot, hw, mid, nT, nB}; returns { ext, int, glass } canvases (UV: u = (z − z0)/L, v = t/2π)
export function paintFuselage(W, H, z0, z1, sec, atlasCanvas) {
  const actx = atlasCanvas.getContext('2d');
  const AW = atlasCanvas.width, AHt = atlasCanvas.height;
  const atlas = actx.getImageData(0, 0, AW, AHt).data;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const ext = mk(), int = mk(), glass = mk();
  const E = ext.getContext('2d').createImageData(W, H), I = int.getContext('2d').createImageData(W, H), G = glass.getContext('2d').createImageData(W, H);
  const e = E.data, it = I.data, g = G.data;
  const L = z1 - z0;
  const pxm = L / W; // m per pixel (along)
  // cheap hash noise for upholstery
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) & 255) / 255; };
  for (let px = 0; px < W; px++) {
    const z = z0 + ((px + 0.5) / W) * L;
    const S = sec(z);
    const cabin = z > -1.25 && z < 2.1;
    for (let py = 0; py < H; py++) {
      const v = 1 - (py + 0.5) / H;
      const t = v * Math.PI * 2;
      const s = Math.sin(t), c = Math.cos(t);
      const up = c >= 0, ex = 2 / (up ? S.nT : S.nB);
      const x = S.hw * Math.sign(s) * Math.abs(s) ** ex;
      const y = S.mid + (up ? S.top - S.mid : S.mid - S.bot) * Math.sign(c) * Math.abs(c) ** ex;
      const ta = t > Math.PI ? Math.PI * 2 - t : t;
      const o = (py * W + px) * 4;
      // base paint
      let r = 239, gg = 239, b = 236;
      const sideW = smoothstep(0.35, 0.6, Math.abs(x) / Math.max(S.hw, 0.01));
      if (sideW > 0) {
        const [au, av] = atlasUV(x, y, z);
        const ax = clamp(Math.floor(au * AW), 0, AW - 1), ay = clamp(Math.floor((1 - av) * AHt), 0, AHt - 1);
        const ai = (ay * AW + ax) * 4;
        r += (atlas[ai] - r) * sideW; gg += (atlas[ai + 1] - gg) * sideW; b += (atlas[ai + 2] - b) * sideW;
      }
      if (y < S.bot + 0.06 && z > -1.0) { r *= 0.96; gg *= 0.96; b *= 0.96; } // belly grime
      let alpha = 255, ir = 0, ig = 0, ib = 0, ia = 255, ga = 0;
      if (cabin) {
        const d = windowSD(z, x, y, ta, S.hw);
        const aa = pxm * 1.2;
        const win = smoothstep(aa, -aa, d); // 1 inside window
        const seal = smoothstep(0.016, 0.009, d) * (1 - win);
        r = r * (1 - seal) + 34 * seal; gg = gg * (1 - seal) + 36 * seal; b = b * (1 - seal) + 40 * seal;
        alpha = Math.round(255 * (1 - win));
        ga = Math.round(255 * smoothstep(0.006, -0.002, d));
        // interior
        const n = hash(px, py) * 10;
        if (y > 0.74) { ir = 176 + n; ig = 170 + n; ib = 160 + n; } // headliner
        else if (y > -0.2) { ir = 104 + n; ig = 100 + n; ib = 95 + n; } // side panels
        else { ir = 56 + n; ig = 54 + n; ib = 52 + n; } // lower trim / carpet kick panels
        // door panel seams inside
        if (Math.abs(z - 0.4) < 0.006 || Math.abs(z + 0.98) < 0.006) { ir *= 0.6; ig *= 0.6; ib *= 0.6; }
        const trim = smoothstep(0.022, 0.016, d) * (1 - win);
        ir = ir * (1 - trim) + 46 * trim; ig = ig * (1 - trim) + 46 * trim; ib = ib * (1 - trim) + 48 * trim;
        ia = alpha;
      }
      e[o] = r; e[o + 1] = gg; e[o + 2] = b; e[o + 3] = alpha;
      it[o] = ir; it[o + 1] = ig; it[o + 2] = ib; it[o + 3] = ia;
      g[o] = g[o + 1] = g[o + 2] = ga; g[o + 3] = 255;
    }
  }
  ext.getContext('2d').putImageData(E, 0, 0);
  int.getContext('2d').putImageData(I, 0, 0);
  glass.getContext('2d').putImageData(G, 0, 0);
  return { ext, int, glass };
}

// ---- Wing livery (planform). u = (x + 5.6)/11.2 ; v = 0.5 + 0.5·chordFrac (top), 0.5 − 0.5·chordFrac (bottom)
export function makeWingTexture(W, H) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#efefec';
  ctx.fillRect(0, 0, W, H);
  const span = 11.2;
  const X = (x) => ((x + 5.6) / span) * W;
  // top half: rows 0..H/2 ; row = (1 − v)·H with v = 0.5 + 0.5f → row = (0.5 − 0.5 f)·H : LE at row H/2, TE at row 0
  const topRow = (f) => (0.5 - 0.5 * f) * H;
  const botRow = (f) => (0.5 + 0.5 * f) * H;
  // walkway (dark anti-slip) near the root on top — real C172 has none, but the wing root fairing seam
  ctx.strokeStyle = 'rgba(60,62,66,0.35)';
  ctx.lineWidth = 1.5;
  for (const x of [-2.6, 2.6, -0.62, 0.62]) { ctx.beginPath(); ctx.moveTo(X(x), 0); ctx.lineTo(X(x), H); ctx.stroke(); }
  // spar rivet lines
  ctx.fillStyle = 'rgba(70,72,76,0.22)';
  for (let x = -5.3; x < 5.3; x += 0.05) {
    if (Math.abs(x) < 0.6) continue;
    for (const f of [0.08, 0.32, 0.68]) { ctx.fillRect(X(x), topRow(f), 1.2, 1.2); ctx.fillRect(X(x), botRow(f), 1.2, 1.2); }
  }
  // fuel caps (top, near root)
  for (const x of [-1.25, 1.25]) {
    ctx.fillStyle = '#9a9a9a';
    ctx.beginPath();
    ctx.ellipse(X(x), topRow(0.2), 0.05 / span * W, 0.035 * H, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.stroke();
  }
  // registration: top of right wing (read from behind) and bottom of left wing
  const reg = (x0, x1, row0, row1, flip) => {
    ctx.save();
    const cx = (X(x0) + X(x1)) / 2, cy = (row0 + row1) / 2;
    ctx.translate(cx, cy);
    if (flip) ctx.scale(-1, 1);
    else ctx.scale(1, -1);
    ctx.fillStyle = '#16213f';
    const h = Math.abs(row1 - row0);
    ctx.font = `bold ${h}px Arial, Helvetica, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(REG).width, want = Math.abs(X(x1) - X(x0));
    ctx.scale(want / w, 1);
    ctx.fillText(REG, 0, 0);
    ctx.restore();
  };
  reg(1.0, 4.4, topRow(0.18), topRow(0.62), false);
  reg(-4.4, -1.0, botRow(0.18), botRow(0.62), true);
  // wing tip stripe
  ctx.fillStyle = NAVY;
  for (const [x0, x1] of [[-5.6, -5.15], [5.15, 5.6]]) ctx.fillRect(Math.min(X(x0), X(x1)), H * 0.5 - 0.06 * H, Math.abs(X(x1) - X(x0)), 0.12 * H);
  return cv;
}

// Generic utility: radial glow sprite
export function glowTexture(size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return cv;
}

// Prop disc alpha texture
export function propDiscTexture(size = 256) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.18, 'rgba(30,30,30,0.0)');
  g.addColorStop(0.25, 'rgba(30,30,30,0.55)');
  g.addColorStop(0.7, 'rgba(40,40,40,0.45)');
  g.addColorStop(0.88, 'rgba(40,40,40,0.35)');
  g.addColorStop(0.9, 'rgba(230,200,40,0.55)');
  g.addColorStop(0.955, 'rgba(230,200,40,0.5)');
  g.addColorStop(0.97, 'rgba(200,40,30,0.5)');
  g.addColorStop(1, 'rgba(200,40,30,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return cv;
}

// Fabric / leather texture
export function fabricTexture(size, base, stripe) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 18;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  if (stripe) {
    ctx.strokeStyle = stripe;
    ctx.lineWidth = size / 64;
    for (let y = size / 8; y < size; y += size / 4) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke(); }
  }
  return cv;
}
export { roundRect };
