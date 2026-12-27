// Earth scenery tiles (docs/EARTH_WORLD.md): loading, decoding, height queries that match the drawn mesh exactly,
// seam stitching between neighbouring tiles and airport flattening.
import * as THREE from 'three';
import { tileName } from './geo.js';
import { OVER_WATER } from './bridges.js';
import { moleCells } from './moles.js';

const SHORE = 70, EDGE = 15; // m: least width of a bank (one and a half elevation cells); a dam into the sea starts to fall this far inside

async function fetchBytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return buf; // a server already removed the gzip layer
  const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}

export class EarthTile {
  constructor(meta, geo, base) {
    this.meta = meta;
    this.name = meta.name;
    this.lat = meta.lat; this.lon = meta.lon;
    this.base = base;
    this.rect = geo.tileRect(meta.lat, meta.lon);
    this.GN = meta.elev.n;
    this.LN = meta.landcover.n;
    this.dx = this.rect.w / (this.GN - 1);
    this.dz = this.rect.h / (this.GN - 1);
    this.loaded = false;
  }

  async load(maxAniso = 4) {
    const m = this.meta;
    const [eb, lb] = await Promise.all([fetchBytes(this.base + m.elev.file), fetchBytes(this.base + m.landcover.file)]);
    const GN = this.GN, q = new Uint16Array(eb.buffer, eb.byteOffset, GN * GN), h = new Float32Array(GN * GN);
    const off = m.elev.offset, sc = m.elev.scale;
    for (let i = 0; i < GN; i++) {
      let p = 0;
      for (let j = 0; j < GN; j++) { const k = i * GN + j; p = (p + q[k]) & 0xffff; h[k] = p * sc - off; }
    }
    this.h = h;
    this.unbridge(lb);
    const LN = this.LN, P = LN * LN;
    const rgba = new Uint8Array(P * 4), wat = new Uint8Array(P);
    for (let k = 0; k < P; k++) {
      rgba[k * 4] = lb[k]; rgba[k * 4 + 1] = lb[P + k]; rgba[k * 4 + 2] = lb[2 * P + k]; rgba[k * 4 + 3] = lb[4 * P + k];
      wat[k] = lb[3 * P + k];
    }
    this.water = wat;
    this.treeP = lb.slice(0, P); // full-resolution tree fraction (3D forests)
    // small copy for CPU queries (map, airports): 256² RGBA tree/built/crop/water
    const S = 256, f = LN / S, sm = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = (y * f) * LN + x * f;
      sm[(y * S + x) * 4] = rgba[k * 4]; sm[(y * S + x) * 4 + 1] = rgba[k * 4 + 1]; sm[(y * S + x) * 4 + 2] = rgba[k * 4 + 2]; sm[(y * S + x) * 4 + 3] = wat[k];
    }
    this.small = sm;
    const mk = (data, fmt) => {
      const t = new THREE.DataTexture(data, LN, LN, fmt, THREE.UnsignedByteType);
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = maxAniso;
      t.needsUpdate = true;
      return t;
    };
    this.landTex = mk(rgba, THREE.RGBAFormat);
    // the RGBA copy is only needed for the upload (CPU queries use .small / .water): free it afterwards
    this.landTex.onUpdate = () => { this.landTex.image = { width: LN, height: LN, data: null }; };
    this.waterTex = mk(wat, THREE.RedFormat);
    this.loaded = true;
  }

  // the satellite maps see a bridge from above: its cells are built-up ground in them, a road lying on the sea. Below the bridges
  // over open water (bridges.js) the land cover becomes water again; the terrain shader keeps the photo's grey strip out there too.
  // The radar heights have crumbs of the deck there, shoals just above the sea: they go under water as well
  unbridge(lb) {
    const LN = this.LN, P = LN * LN, sx = this.rect.w / LN, sz = this.rect.h / LN, R = 75, hit = new Set();
    for (const l of OVER_WATER[this.name] || []) for (let k = 2; k < l.length; k += 2) {
      const ax = l[k - 2] / 65536 * LN, az = l[k - 1] / 65536 * LN, dx = l[k] / 65536 * LN - ax, dz = l[k + 1] / 65536 * LN - az;
      const n = Math.max(1, Math.ceil(Math.hypot(dx * sx, dz * sz) / 15));
      for (let s = 0; s <= n; s++) {
        const x = ax + dx * s / n, z = az + dz * s / n;
        for (let i = Math.max(0, Math.floor(z - R / sz)); i <= Math.min(LN - 1, z + R / sz); i++) for (let j = Math.max(0, Math.floor(x - R / sx)); j <= Math.min(LN - 1, x + R / sx); j++) if (Math.hypot((j + 0.5 - x) * sx, (i + 0.5 - z) * sz) < R) hit.add(i * LN + j);
      }
    }
    const GN = this.GN, h = this.h;
    for (const q of hit) {
      lb[q] = lb[P + q] = lb[2 * P + q] = lb[4 * P + q] = 0; lb[3 * P + q] = 255;
      if (GN === LN + 1) for (const k of [0, 1, GN, GN + 1]) { const v = Math.floor(q / LN) * GN + q % LN + k; if (h[v] > -6 && h[v] < 4) h[v] = -6; }
    }
    // breakwaters and piers the same way (moles.js); heights only where nothing but water is left around them
    const mc = moleCells(this, lb); this.mole = mc.land; for (const q of mc.photo) { hit.add(q); lb[q] = lb[P + q] = lb[2 * P + q] = lb[4 * P + q] = 0; lb[3 * P + q] = 255; }
    for (const q of this.mole) { lb[q] = lb[P + q] = lb[2 * P + q] = lb[4 * P + q] = 0; lb[3 * P + q] = 255; }
    const wet = (i, j) => i < 0 || j < 0 || i >= LN || j >= LN || lb[3 * P + i * LN + j] >= 128;
    if (GN === LN + 1) for (const q of this.mole) { const i = Math.floor(q / LN), j = q % LN; for (const [a, b] of [[i, j], [i, j + 1], [i + 1, j], [i + 1, j + 1]]) { const v = a * GN + b; if (h[v] > -6 && h[v] < 9 && wet(a, b) && wet(a - 1, b) && wet(a, b - 1) && wet(a - 1, b - 1)) h[v] = -6; } }
    this.brg = hit;
  }

  // streaming: free the GPU textures and the CPU arrays (the tile can be loaded again later)
  unload() {
    this.landTex?.dispose(); this.waterTex?.dispose();
    this.landTex = this.waterTex = null; this.hasRelief = false;
    this.h = this.water = this.small = this.levels = this.treeP = this.brg = this.mole = null;
    this.loaded = false;
  }

  // freshly decoded heights are final after stitch() + flatten(); then the LOD min/max pyramid is built
  buildPyramid(maxLevel) {
    const GN = this.GN, cellsLeaf = (GN - 1) >> maxLevel, h = this.h;
    this.levels = [];
    let n = 1 << maxLevel;
    let mn = new Float32Array(n * n), mx = new Float32Array(n * n);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      let lo = Infinity, hi = -Infinity;
      for (let i = a * cellsLeaf; i <= (a + 1) * cellsLeaf; i += 2) for (let j = b * cellsLeaf; j <= (b + 1) * cellsLeaf; j += 2) {
        const v = h[i * GN + j]; if (v < lo) lo = v; if (v > hi) hi = v;
      }
      mn[a * n + b] = lo; mx[a * n + b] = hi;
    }
    this.levels[maxLevel] = { mn, mx };
    for (let L = maxLevel - 1; L >= 0; L--) {
      const n2 = 1 << L, c = this.levels[L + 1];
      mn = new Float32Array(n2 * n2); mx = new Float32Array(n2 * n2);
      for (let a = 0; a < n2; a++) for (let b = 0; b < n2; b++) {
        const k = [(2 * a) * n + 2 * b, (2 * a) * n + 2 * b + 1, (2 * a + 1) * n + 2 * b, (2 * a + 1) * n + 2 * b + 1];
        mn[a * n2 + b] = Math.min(...k.map((q) => c.mn[q])); mx[a * n2 + b] = Math.max(...k.map((q) => c.mx[q]));
      }
      this.levels[L] = { mn, mx };
      n = n2;
    }
  }

  // relief normals for the terrain shader (per-pixel sun shading beyond the vertex resolution of the coarser LODs),
  // packed with the water fraction into one RGBA texture (the terrain shader is at the 16 sampler limit):
  // R water, G/B normal x/z of each elevation cell (= land cover texel), from the final (stitched, flattened) heights,
  // A 0 below a bridge over water (the photo shows the bridge there)
  buildNormalTex() {
    const GN = this.GN, LN = this.LN, h = this.h, wat = this.water;
    if (LN !== GN - 1 || !wat) return null;
    const d = new Uint8Array(LN * LN * 4), sx = this.dx, sz = this.dz;
    for (let i = 0; i < LN; i++) for (let j = 0; j < LN; j++) {
      const a = i * GN + j, h00 = h[a], h01 = h[a + 1], h10 = h[a + GN], h11 = h[a + GN + 1];
      const gx = (h01 - h00 + h11 - h10) * 0.5 / sx, gz = (h10 - h00 + h11 - h01) * 0.5 / sz;
      const il = 1 / Math.sqrt(gx * gx + gz * gz + 1), k = (i * LN + j) * 4;
      d[k] = wat[i * LN + j]; d[k + 1] = Math.round((0.5 - 0.5 * gx * il) * 255); d[k + 2] = Math.round((0.5 - 0.5 * gz * il) * 255); d[k + 3] = 255;
    }
    for (const q of this.brg || []) d[q * 4 + 3] = 0;
    const t = new THREE.DataTexture(d, LN, LN, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = this.landTex?.anisotropy || 4;
    t.needsUpdate = true;
    t.onUpdate = () => { t.image = { width: LN, height: LN, data: null }; };
    this.waterTex?.dispose();
    this.waterTex = t;
    this.hasRelief = true;
    return t;
  }

  // ground raised where the maps show water: its cells count as bare ground and as water at once (a sum above 1 is never in the
  // maps), the terrain shader draws the slope of an embankment there. Before the first upload of the land cover.
  bank(i, j) {
    const LN = this.LN, D = this.landTex?.image?.data;
    if (!D || LN !== this.GN - 1) return;
    for (let a = Math.max(0, i - 1); a <= Math.min(LN - 1, i); a++) for (let b = Math.max(0, j - 1); b <= Math.min(LN - 1, j); b++) { const q = a * LN + b; if (this.water[q] > 25) D[q * 4 + 3] = 255; }
  }

  contains(x, z) { const r = this.rect; return x >= r.x0 && x <= r.x0 + r.w && z >= r.z0 && z <= r.z0 + r.h; }

  // height on the finest mesh (same triangle split as the chunk index: a-c-b / b-c-d, diagonal b-c)
  heightAt(x, z) {
    const GN = this.GN, h = this.h;
    let fx = (x - this.rect.x0) / this.dx, fz = (z - this.rect.z0) / this.dz;
    fx = Math.min(GN - 1.000001, Math.max(0, fx)); fz = Math.min(GN - 1.000001, Math.max(0, fz));
    const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i, k = i * GN + j;
    const ha = h[k], hb = h[k + 1], hc = h[k + GN], hd = h[k + GN + 1];
    if (tx + tz <= 1) return ha + (hb - ha) * tx + (hc - ha) * tz;
    return hd + (hc - hd) * (1 - tx) + (hb - hd) * (1 - tz);
  }

  // land-cover fraction (0..1) from the full-resolution planes: 3 = water, else small RGBA channel
  waterAt(x, z) {
    const LN = this.LN;
    const fx = Math.min(LN - 1, Math.max(0, Math.floor((x - this.rect.x0) / this.rect.w * LN)));
    const fz = Math.min(LN - 1, Math.max(0, Math.floor((z - this.rect.z0) / this.rect.h * LN)));
    return this.water[fz * LN + fx] / 255;
  }
  waterMix(x, z) { // the same, blended between the cells
    const LN = this.LN, p = this.water;
    const fx = Math.min(LN - 1.001, Math.max(0, (x - this.rect.x0) / this.rect.w * LN - 0.5)), fz = Math.min(LN - 1.001, Math.max(0, (z - this.rect.z0) / this.rect.h * LN - 0.5));
    const j = fx | 0, i = fz | 0, tx = fx - j, tz = fz - i, k = i * LN + j;
    return ((p[k] * (1 - tx) + p[k + 1] * tx) * (1 - tz) + (p[k + LN] * (1 - tx) + p[k + LN + 1] * tx) * tz) / 255;
  }
  treeAt(x, z) {
    const LN = this.LN, p = this.treeP;
    const fx = Math.min(LN - 1.001, Math.max(0, (x - this.rect.x0) / this.rect.w * LN - 0.5)), fz = Math.min(LN - 1.001, Math.max(0, (z - this.rect.z0) / this.rect.h * LN - 0.5));
    const j = fx | 0, i = fz | 0, tx = fx - j, tz = fz - i, k = i * LN + j;
    return ((p[k] * (1 - tx) + p[k + 1] * tx) * (1 - tz) + (p[k + LN] * (1 - tx) + p[k + LN + 1] * tx) * tz) / 255;
  }
  coverAt(x, z, c) {
    const S = 256;
    const fx = Math.min(S - 1, Math.max(0, Math.floor((x - this.rect.x0) / this.rect.w * S)));
    const fz = Math.min(S - 1, Math.max(0, Math.floor((z - this.rect.z0) / this.rect.h * S)));
    return this.small[(fz * S + fx) * 4 + c] / 255;
  }
}

// Collection of the installed tiles: index.json -> tile.json metadata; elevation / land cover loaded on demand.
export class TileSet {
  constructor(geo, base) {
    this.geo = geo;
    this.base = base;
    this.tiles = new Map(); // name -> EarthTile
  }
  // installed tiles = index.json (developer bake) + every installed scenery pack: packs.json (shipped with the game)
  // lists the packs, an unzipped pack adds packs/<id>.json with its tile list (tools/earth/pack_regions.mjs).
  // Any subset works; tiles that are not installed are open sea.
  static async index(base) {
    const tiles = new Set();
    let found = false;
    const get = async (u) => { try { const r = await fetch(base + u, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    const idx = await get('index.json');
    if (idx && idx.tiles) { for (const t of idx.tiles) tiles.add(t); found = true; }
    const man = await get('packs.json');
    if (man && man.packs) {
      const ps = await Promise.all(man.packs.map((p) => get(`packs/${p.id}.json`)));
      for (const p of ps) if (p && p.tiles) { for (const t of p.tiles) tiles.add(t); found = true; }
    }
    if (!found) throw new Error('no earth scenery installed (scenery/earth/index.json or a scenery pack): run node tools/earth/bake.mjs');
    return { version: 1, tiles: [...tiles].sort() };
  }
  async loadMeta(names) {
    const metas = await Promise.all(names.map(async (n) => { const r = await fetch(`${this.base}${n}/tile.json`); return r.ok ? r.json() : null; }));
    for (const m of metas) if (m) this.tiles.set(m.name, new EarthTile(m, this.geo, `${this.base}${m.name}/`));
  }
  tileAt(x, z) {
    const l = this._last; // (asked thousands of times in a row for the same tile)
    if (l && l.loaded) { const r = l.rect; if (x >= r.x0 && z >= r.z0 && x < r.x0 + r.w && z < r.z0 + r.h) return l; }
    const [lat, lon] = this.geo.toLatLon(x, z);
    const t = this.tiles.get(tileName(Math.floor(lat), Math.floor(lon)));
    return t && t.loaded ? (this._last = t) : null;
  }
  // a tile arriving later adopts the shared edges of its loaded neighbours (they keep their heights, so their cached
  // chunks stay valid; tiles of one bake share edge samples anyway)
  stitchTile(t) {
    const GN = t.GN;
    const nb = (dl, dn) => { const o = this.tiles.get(tileName(t.lat + dl, t.lon + dn)); return o && o.loaded && o.GN === GN && o !== t ? o : null; };
    const e = nb(0, 1), w = nb(0, -1), n = nb(1, 0), s = nb(-1, 0);
    if (e) for (let i = 0; i < GN; i++) t.h[i * GN + GN - 1] = e.h[i * GN];
    if (w) for (let i = 0; i < GN; i++) t.h[i * GN] = w.h[i * GN + GN - 1];
    if (n) for (let j = 0; j < GN; j++) t.h[j] = n.h[(GN - 1) * GN + j];
    if (s) for (let j = 0; j < GN; j++) t.h[(GN - 1) * GN + j] = s.h[j];
  }
  // average the shared edges of loaded neighbours (bakes of different jobs may differ by a sample)
  stitch() {
    for (const t of this.tiles.values()) {
      if (!t.loaded) continue;
      const GN = t.GN;
      const e = this.tiles.get(tileName(t.lat, t.lon + 1));
      if (e && e.loaded && e.GN === GN) for (let i = 0; i < GN; i++) { const a = i * GN + GN - 1, b = i * GN; const v = (t.h[a] + e.h[b]) / 2; t.h[a] = e.h[b] = v; }
      const n = this.tiles.get(tileName(t.lat + 1, t.lon));
      if (n && n.loaded && n.GN === GN) for (let j = 0; j < GN; j++) { const a = j, b = (GN - 1) * GN + j; const v = (t.h[a] + n.h[b]) / 2; t.h[a] = n.h[b] = v; }
    }
  }
  // airports: blend the terrain to the field elevation around the paved areas (same rule on every tile, so seams
  // stay closed). _flat: oriented rectangles { cx, cz, heading, length, width }, _rings: aerodrome boundaries [[x, z], …].
  // Called once per loaded tile.
  flatten(airports, only = null) {
    for (const t of this.tiles.values()) {
      if (!t.loaded || (only && t !== only)) continue;
      const GN = t.GN, r = t.rect;
      for (const a of airports) {
        const R = a._radius + a._blend;
        if (a.x + R < r.x0 || a.x - R > r.x0 + r.w || a.z + R < r.z0 || a.z - R > r.z0 + r.h) continue;
        const rects = a._flat.map((p) => { const h = p.heading * Math.PI / 180; return { ...p, fx: Math.sin(h), fz: -Math.cos(h) }; });
        const j0 = Math.max(0, Math.floor((a.x - R - r.x0) / t.dx)), j1 = Math.min(GN - 1, Math.ceil((a.x + R - r.x0) / t.dx));
        const i0 = Math.max(0, Math.floor((a.z - R - r.z0) / t.dz)), i1 = Math.min(GN - 1, Math.ceil((a.z + R - r.z0) / t.dz));
        if (i1 < i0 || j1 < j0) continue;
        // distance to the nearest level area (-EDGE well inside one): each only visits the grid points of its own box + blend
        const WJ = j1 - j0 + 1, dist = new Float32Array((i1 - i0 + 1) * WJ).fill(Infinity);
        for (const p of a._rings || []) { // outline of the aerodrome: edge by edge, then the rows between the crossings are inside
          const B = a._blend, n = p.length, Q = new Float32Array(dist.length).fill(Infinity), cross = Array.from({ length: i1 - i0 + 1 }, () => []);
          let xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity;
          for (const [x, z] of p) { xa = Math.min(xa, x); xb = Math.max(xb, x); za = Math.min(za, z); zb = Math.max(zb, z); }
          if ((xb - xa) * (zb - za) > 2.5e8) continue; // guard: absurd boundaries
          for (let e = 0, f = n - 1; e < n; f = e++) {
            const ax = p[f][0], az = p[f][1], ex = p[e][0] - ax, ez = p[e][1] - az, ll = ex * ex + ez * ez;
            if (ll < 1e-6) continue;
            const ej0 = Math.max(j0, Math.ceil((Math.min(ax, ax + ex) - B - r.x0) / t.dx)), ej1 = Math.min(j1, Math.floor((Math.max(ax, ax + ex) + B - r.x0) / t.dx));
            const ei0 = Math.max(i0, Math.ceil((Math.min(az, az + ez) - B - r.z0) / t.dz)), ei1 = Math.min(i1, Math.floor((Math.max(az, az + ez) + B - r.z0) / t.dz));
            for (let i = ei0; i <= ei1; i++) {
              const pz = r.z0 + i * t.dz - az;
              if (az > pz + az !== az + ez > pz + az) cross[i - i0].push(ax + ex * pz / ez);
              for (let j = ej0, k = (i - i0) * WJ + ej0 - j0; j <= ej1; j++, k++) {
                const px = r.x0 + j * t.dx - ax, u = (px * ex + pz * ez) / ll, s = u < 0 ? 0 : u > 1 ? 1 : u, qx = px - s * ex, qz = pz - s * ez, q = qx * qx + qz * qz;
                if (q < Q[k]) Q[k] = q;
              }
            }
          }
          for (let i = i0; i <= i1; i++) {
            const c = cross[i - i0].sort((u, v) => u - v);
            for (let j = j0, k = (i - i0) * WJ, m = 0; j <= j1; j++, k++) {
              const x = r.x0 + j * t.dx;
              while (m < c.length && c[m] <= x) m++;
              const q = Math.sqrt(Q[k]), d = m & 1 ? -Math.min(q, EDGE) : q;
              if (d < dist[k]) dist[k] = d;
            }
          }
        }
        for (const p of rects) {
          const ext = (Math.abs(p.fx) * p.length + Math.abs(p.fz) * p.width) / 2 + a._blend, extz = (Math.abs(p.fz) * p.length + Math.abs(p.fx) * p.width) / 2 + a._blend;
          const pj0 = Math.max(j0, Math.floor((p.cx - ext - r.x0) / t.dx)), pj1 = Math.min(j1, Math.ceil((p.cx + ext - r.x0) / t.dx));
          const pi0 = Math.max(i0, Math.floor((p.cz - extz - r.z0) / t.dz)), pi1 = Math.min(i1, Math.ceil((p.cz + extz - r.z0) / t.dz));
          // nothing to do where its own ground is level already (most pavements lie inside the outline)
          let open = false, seen = 0;
          for (let i = Math.max(i0, Math.floor((p.cz - extz + a._blend - r.z0) / t.dz)), ie = Math.min(i1, Math.ceil((p.cz + extz - a._blend - r.z0) / t.dz)); i <= ie && !open; i++)
            for (let j = Math.max(j0, Math.floor((p.cx - ext + a._blend - r.x0) / t.dx)), je = Math.min(j1, Math.ceil((p.cx + ext - a._blend - r.x0) / t.dx)); j <= je; j++) { seen++; if (dist[(i - i0) * WJ + j - j0] > 0) { open = true; break; } }
          if (seen && !open) continue;
          for (let i = pi0; i <= pi1; i++) for (let j = pj0; j <= pj1; j++) {
            const k = (i - i0) * WJ + j - j0;
            if (dist[k] <= -EDGE) continue;
            const dx = r.x0 + j * t.dx - p.cx, dz = r.z0 + i * t.dz - p.cz;
            const u = Math.abs(dx * p.fx + dz * p.fz) - p.length / 2, v = Math.abs(dx * -p.fz + dz * p.fx) - p.width / 2;
            const dd = u <= 0 ? (v <= 0 ? -EDGE : v) : v <= 0 ? u : Math.sqrt(u * u + v * v);
            if (dd < dist[k]) dist[k] = dd;
          }
        }
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const x = r.x0 + j * t.dx, z = r.z0 + i * t.dz;
          const d = Math.max(0, dist[(i - i0) * WJ + j - j0]), k = i * GN + j;
          const fe = a.elev - 0.15 + (a._gx || 0) * (x - a.x) + (a._gz || 0) * (z - a.z); // sloped field plane
          if (d >= a._blend) continue;
          const was = t.h[k];
          if (was < 0) { // the sea beside a coastal runway stays level: a dam falls to it in a straight slope, so its foot is a clean line
            t.h[k] = Math.max(was, fe - (EDGE + dist[(i - i0) * WJ + j - j0]) * Math.min(0.5, Math.max(0.25, fe / 70)));
          } else { // lower ground is back after six times the height difference (banks of 1 in 4 at most), hills only at the full distance (clear approaches)
            const bl = was > fe ? a._blend : Math.min(a._blend, Math.max(SHORE, 6 * (fe - was)));
            if (d >= bl) continue;
            const s = d / bl, w = s * s * (3 - 2 * s);
            t.h[k] = fe + (was - fe) * w;
          }
          if (t.h[k] > Math.max(was, 0) + 1) t.bank(i, j);
        }
      }
    }
  }
}
