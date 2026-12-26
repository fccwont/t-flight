// node sim/world/dev/mapdump.mjs out.png [x z sizeMeters] — terrain + landcover + layout preview
import { NC, HALF, COARSE, SIZE } from '../gen.js';
import { prepareWorld } from '../prepare.js';
import { Landcover } from '../landcover.js';
import { tileNoiseData } from '../noise.js';
import { ROAD_SPECS } from '../layout.js';
import { writePNG } from './png.mjs';

// stub THREE-dependent parts of Landcover: run with a fake DataTexture via global import map is not possible,
// so Landcover is constructed normally (three is resolvable through node_modules? no) -> we guard below.
const t0 = Date.now();
const { gen, airports, towns, lakes } = prepareWorld();
console.log('prepare ms', Date.now() - t0);
let lc = null;
try {
  const nd = tileNoiseData(256, 77);
  const t1 = Date.now();
  lc = new Landcover(gen, towns, airports, lakes, nd, 256);
  console.log('landcover ms', Date.now() - t1);
} catch (e) { console.log('landcover skipped', e.message); }
for (const a of airports) console.log(a.id, a.name, 'elev', a.elev);
for (const l of lakes) console.log('lake', l.name, 'level', l.level);
const [, , out = '_shots/w_map.png', cxs, czs, szs] = process.argv;
const cx = cxs ? +cxs : 0, cz = czs ? +czs : 0, span = szs ? +szs : SIZE;
const S = 1024, rgb = new Uint8Array(S * S * 3);
const px = (x) => ((x - cx) / span + 0.5) * S, pz = (z) => ((z - cz) / span + 0.5) * S;
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const wx = cx + (x / S - 0.5) * span, wz = cz + (y / S - 0.5) * span;
  const h = span < SIZE / 4 ? gen.height(wx, wz) : gen.finalAt(wx, wz);
  const e = span / S;
  const hl = span < SIZE / 4 ? gen.height(wx - e, wz) : gen.finalAt(wx - e, wz), hu = span < SIZE / 4 ? gen.height(wx, wz - e) : gen.finalAt(wx, wz - e);
  const shade = Math.max(0.45, Math.min(1.5, 1 + ((hl - h) + (hu - h)) * 0.6 / Math.max(e, 1) * 3));
  let c;
  let water = h < 0;
  for (const l of lakes) if (h < l.level - 0.3 && Math.hypot(wx - l.x, wz - l.z) < l.r * 1.6) water = true;
  if (water) c = [30, 80, 140];
  else if (h < 3) c = [220, 200, 150];
  else if (h > 1400) c = [240, 240, 250];
  else {
    c = [95, 125, 60];
    if (lc) {
      const f = lc.forest(wx, wz), u = lc.urban(wx, wz), fa = lc.farm(wx, wz);
      c = c.map((v, k) => v * (1 - fa) + [170, 160, 90][k] * fa);
      c = c.map((v, k) => v * (1 - f) + [40, 75, 35][k] * f);
      c = c.map((v, k) => v * (1 - u) + [150, 145, 140][k] * u);
    }
    if (h > 900) c = c.map((v, k) => v * 0.5 + [140, 125, 110][k] * 0.5);
  }
  const grid = Math.abs(wx % 10000) < e || Math.abs(wz % 10000) < e;
  for (let k = 0; k < 3; k++) rgb[(y * S + x) * 3 + k] = grid ? 255 : Math.max(0, Math.min(255, c[k] * (water ? 1 : shade)));
}
const dot = (x, z, col, r = 1) => {
  const X = Math.round(px(x)), Y = Math.round(pz(z));
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const xx = X + dx, yy = Y + dy;
    if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue;
    rgb.set(col, (yy * S + xx) * 3);
  }
};
for (const r of ROAD_SPECS) for (let i = 0; i < r.pts.length - 1; i++) {
  const [a, b] = [r.pts[i], r.pts[i + 1]];
  for (let t = 0; t <= 1; t += 0.002) dot(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, r.bridge ? [255, 255, 0] : [60, 60, 60], 0);
}
for (const a of airports) for (const p of a._paved) {
  const h = p.heading * Math.PI / 180, dx = Math.sin(h), dz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
  const step = span / S / 2;
  for (let u = -p.length / 2; u <= p.length / 2; u += step) for (let v = -p.width / 2; v <= p.width / 2; v += step)
    dot(p.cx + dx * u + rx * v, p.cz + dz * u + rz * v, p.kind === 'runway' ? (p.surface === 'grass' ? [120, 200, 120] : [20, 20, 20]) : [110, 110, 110], 0);
}
for (const t of towns) dot(t.x, t.z, [255, 0, 0], 3);
writePNG(out, S, S, rgb);
console.log('wrote', out);
