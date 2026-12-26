// Earth scenery tiles (docs/EARTH_WORLD.md): loading, decoding, height queries that match the drawn mesh exactly,
// seam stitching between neighbouring tiles and airport flattening.
import * as THREE from 'three';
import { tileName } from './geo.js';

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

  // streaming: free the GPU textures and the CPU arrays (the tile can be loaded again later)
  unload() {
    this.landTex?.dispose(); this.waterTex?.dispose();
    this.landTex = this.waterTex = null; this.hasRelief = false;
    this.h = this.water = this.small = this.levels = this.treeP = null;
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
  // R water, G/B normal x/z of each elevation cell (= land cover texel), from the final (stitched, flattened) heights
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
    const [lat, lon] = this.geo.toLatLon(x, z);
    const t = this.tiles.get(tileName(Math.floor(lat), Math.floor(lon)));
    return t && t.loaded ? t : null;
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
  // stay closed). rects: oriented rectangles { cx, cz, heading, length, width }.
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
        // distance to the nearest flat rect: each rect only visits the grid points of its own box + blend
        const WJ = j1 - j0 + 1, dist = new Float32Array((i1 - i0 + 1) * WJ).fill(Infinity);
        for (const p of rects) {
          const ext = (Math.abs(p.fx) * p.length + Math.abs(p.fz) * p.width) / 2 + a._blend, extz = (Math.abs(p.fz) * p.length + Math.abs(p.fx) * p.width) / 2 + a._blend;
          const pj0 = Math.max(j0, Math.floor((p.cx - ext - r.x0) / t.dx)), pj1 = Math.min(j1, Math.ceil((p.cx + ext - r.x0) / t.dx));
          const pi0 = Math.max(i0, Math.floor((p.cz - extz - r.z0) / t.dz)), pi1 = Math.min(i1, Math.ceil((p.cz + extz - r.z0) / t.dz));
          for (let i = pi0; i <= pi1; i++) for (let j = pj0; j <= pj1; j++) {
            const dx = r.x0 + j * t.dx - p.cx, dz = r.z0 + i * t.dz - p.cz;
            const u = Math.abs(dx * p.fx + dz * p.fz) - p.length / 2, v = Math.abs(dx * -p.fz + dz * p.fx) - p.width / 2;
            const dd = Math.hypot(Math.max(u, 0), Math.max(v, 0)), k = (i - i0) * WJ + j - j0;
            if (dd < dist[k]) dist[k] = dd;
          }
        }
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
          const x = r.x0 + j * t.dx, z = r.z0 + i * t.dz;
          const d = dist[(i - i0) * WJ + j - j0];
          if (d >= a._blend) continue;
          const s = d / a._blend, w = s * s * (3 - 2 * s), k = i * GN + j;
          const fe = a.elev - 0.15 + (a._gx || 0) * (x - a.x) + (a._gz || 0) * (z - a.z); // sloped field plane
          t.h[k] = fe + (t.h[k] - fe) * w;
        }
      }
    }
  }
}
