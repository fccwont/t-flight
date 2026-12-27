// Türkiye world for the jets page: EarthWorld (sim/world/earth) plus what fast jets need
//  - origin / first tiles at the chosen start (carrier station, air base, practice range) instead of ?start=<ICAO>
//  - streaming that looks ahead along the flight path (Mach 3 crosses a 1° tile in about 100 s)
//  - a coarse backdrop of the whole country (870 m photo colour, 3.5 km relief) for every tile that is not loaded:
//    no holes from FL800, and terrainHeight / groundAt use the same coarse surface there, so physics = what is drawn
//  - mapWindow(): a sharp local chart for the MFD map pages (the country map is 3 km per pixel)
import * as THREE from 'three';
import { EarthWorld, EARTH_BASE } from '../world/earth/EarthWorld.js';
import { tileName } from '../world/earth/geo.js';
import { extendStandard } from '../world/shaderlib.js';

const N = 32; // backdrop cells per tile edge
const FAR_COLOR = /* glsl */ `
{ vec3 c = texture2D(map, vMapUv).rgb; // same grade as photo.js uPhGrade
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 0.8);
  c = pow(max(c, 0.0) / 0.12, vec3(1.05)) * 0.12;
  diffuseColor.rgb *= c * vec3(0.985, 1.0, 1.015) * 0.95; }`;

export class JetEarthWorld extends EarthWorld {
  constructor(opts) {
    super(opts);
    this.place = opts.place; // [lat, lon] of the start
    this.vel = [0, 0]; // aircraft velocity (x, z), written by main.js every frame
    this.inflight = new Map();
    this.farGrids = new Map();
  }
  _startHint() { return this.geo.toXZ(this.place[0], this.place[1]); }

  async init(progress) {
    await super.init(progress);
    try { this._buildBackdrop(); } catch (e) { console.warn('far terrain:', e); }
  }

  // ---------- backdrop ----------
  // corner heights (33 x 33) of a tile from the country overview (128 px per degree)
  _farGrid(t) {
    let g = this.farGrids.get(t.name);
    if (g || !this.overview) return g || null;
    const o = this.overview, PX = o.px, s = PX / N, F = o.height, W = o.w, H = o.h;
    const r0 = (o.la1 - t.lat - 1) * PX, c0 = (t.lon - o.lo0) * PX;
    g = new Float32Array((N + 1) * (N + 1));
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      let sum = 0, n = 0;
      for (let y = -1; y <= 0; y++) for (let x = -1; x <= 0; x++) {
        const r = r0 + i * s + y, c = c0 + j * s + x;
        if (r < 0 || c < 0 || r >= H || c >= W) continue;
        const v = F[r * W + c];
        sum += v === o.nodata ? -30 : Math.max(v, -30); n++;
      }
      g[i * (N + 1) + j] = n ? sum / n : -30;
    }
    this.farGrids.set(t.name, g);
    return g;
  }
  _tileAny(x, z) { const [lat, lon] = this.geo.toLatLon(x, z); return this.tileSet.tiles.get(tileName(Math.floor(lat), Math.floor(lon))) || null; }
  // coarse height where the tile is installed but not loaded (null = open sea / no scenery)
  farHeight(x, z) {
    if (!this.backdrop) return null;
    const t = this._tileAny(x, z), g = t && this._farGrid(t);
    if (!g) return null;
    const fx = Math.min(N - 1e-6, Math.max(0, (x - t.rect.x0) / t.rect.w * N)), fz = Math.min(N - 1e-6, Math.max(0, (z - t.rect.z0) / t.rect.h * N));
    const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i, k = i * (N + 1) + j;
    const a = g[k], b = g[k + 1], c = g[k + N + 1], d = g[k + N + 2];
    return tx + tz <= 1 ? a + (b - a) * tx + (c - a) * tz : d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }
  _buildBackdrop() {
    if (!this.overview) return;
    const tex = new THREE.TextureLoader().load(EARTH_BASE + 'far.jpg');
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
    extendStandard(mat, { color: FAR_COLOR, key: 'earth-far' });
    mat.userData.__worldSetup = true;
    this.backdrop = new THREE.Group();
    this.backdrop.name = 'earth-far';
    const idx = [], V = N + 1, o = this.overview;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = i * V + j, b = a + 1, c = a + V, d = c + 1; idx.push(a, c, b, b, c, d); }
    const index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    for (const t of this.tileSet.tiles.values()) {
      const g = this._farGrid(t), pos = new Float32Array(V * V * 3), uv = new Float32Array(V * V * 2);
      for (let i = 0; i < V; i++) for (let j = 0; j < V; j++) {
        const k = i * V + j;
        pos[k * 3] = j / N * t.rect.w; pos[k * 3 + 1] = g[k]; pos[k * 3 + 2] = i / N * t.rect.h;
        uv[k * 2] = (t.lon + j / N - o.lo0) / (o.lo1 - o.lo0); uv[k * 2 + 1] = 1 - (o.la1 - (t.lat + 1) + i / N) / (o.la1 - o.la0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(index);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mat);
      m.position.set(t.rect.x0, 0, t.rect.z0);
      m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld();
      m.userData.tile = t; m.userData.noLOD = true; m.renderOrder = 0.6;
      m.visible = true; // until _updateBackdrop()
      this.backdrop.add(m);
    }
    this.root.add(this.backdrop);
  }
  // hidden once the real terrain covers the whole tile. Its chunks are built a few per frame, so until then the backdrop
  // stays, sunk below them (a hole would show the sea plane inland)
  _updateBackdrop(cp) {
    if (!this.backdrop) return;
    const area = new Map();
    for (const e of this.terrain.shown) area.set(e.node.t, (area.get(e.node.t) || 0) + 1 / 4 ** e.node.L);
    for (const m of this.backdrop.children) {
      const t = m.userData.tile, a = area.get(t) || 0;
      m.userData.full = a > 0 && (m.userData.full || a > 0.9999);
      const y = a > 0 ? -250 : 0;
      if (m.position.y !== y) { // sunk: 2 % wider on each side, so no sea shows along its edges
        const k = y ? 0.02 : 0;
        m.position.set(t.rect.x0 - k * t.rect.w, y, t.rect.z0 - k * t.rect.h); m.scale.set(1 + 2 * k, 1, 1 + 2 * k);
        m.updateMatrix(); m.updateMatrixWorld(true);
      }
      m.visible = !m.userData.full && this._tileDist(t, cp.x, cp.z) < 380000;
    }
  }

  terrainHeight(x, z) {
    const t = this.tileSet.tileAt(x, z);
    return t ? t.heightAt(x, z) : this.farHeight(x, z) ?? -60;
  }
  groundAt(x, z) {
    const g = super.groundAt(x, z);
    if (g.water && g.height === 0 && this.backdrop && !this.tileSet.tileAt(x, z)) {
      const h = this.farHeight(x, z);
      if (h > 0) return { height: h, surface: 'grass', water: false, grass: true, paved: false, coarse: true };
    }
    return g;
  }

  // ---------- streaming ----------
  // distance of a tile to the aircraft and to where it will be in 30 / 60 / 90 s (further ahead counts a bit less)
  _need(t, cp) {
    const [vx, vz] = this.vel, sp = Math.hypot(vx, vz);
    let d = this._tileDist(t, cp.x, cp.z);
    if (sp > 90) for (const s of [30, 60, 90]) d = Math.min(d, this._tileDist(t, cp.x + vx * s, cp.z + vz * s) + 15000 + s * 200);
    return d;
  }
  _stream(cp) {
    const all = [...this.tileSet.tiles.values()], max = Math.hypot(...this.vel) > 350 ? 2 : 1;
    for (const t of all) if (t.loaded && this._need(t, cp) > this.unloadR) this._unloadTile(t);
    const want = all.filter((t) => !t.loaded && !t._failed && !this.inflight.has(t) && this._need(t, cp) < this.loadR).sort((a, b) => this._need(a, cp) - this._need(b, cp));
    while (this.inflight.size < max && want.length) this._load(want.shift());
  }
  _load(t) {
    const p = t.load(this.aniso).then(() => { this._onTileLoaded(t); this.onTile?.(t); })
      .catch((e) => { console.warn('tile load failed', t.name, e); t._failed = true; })
      .finally(() => this.inflight.delete(t));
    this.inflight.set(t, p);
    return p;
  }
  // load (now) every tile within r metres of the points
  missing(pts, r = 3000) { return [...this.tileSet.tiles.values()].filter((t) => !t.loaded && !t._failed && pts.some(([x, z]) => this._tileDist(t, x, z) < r)); }
  async ensure(pts, r = 3000) { for (const t of this.missing(pts, r)) await (this.inflight.get(t) || this._load(t)); }

  // ---------- local chart for the MFDs: 320 x 320 km around the aircraft, drawn in small slices ----------
  mapWindow(x, z) {
    if (!this.overview) return null;
    const S = 512, R = 160000, m = this._mw;
    if (!this._mwJob && (!m || Math.hypot(m.x - x, m.z - z) > 45000)) {
      const c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d');
      this._mwJob = { c, g, x, z, y: 0, img: g.createImageData(S, S) };
      this._mwP ||= this.overview.painter(this);
    }
    return this._mw || null;
  }
  // a slice of the ordered chart, every frame (a display out of sight is not drawn and could not carry it on)
  _mwStep(ms = 2) {
    const J = this._mwJob, S = J.c.width, R = 160000, px = 2 * R / S, t0 = performance.now();
    while (J.y < S && performance.now() - t0 < ms) { for (let i = 0; i < S; i++) this._mwP.paint(J.x - R + (i + 0.5) * px, J.z - R + (J.y + 0.5) * px, J.img.data, (J.y * S + i) * 4, 0); J.y++; }
    if (J.y < S) return;
    J.g.putImageData(J.img, 0, 0);
    J.g.globalCompositeOperation = 'saturation'; J.g.fillStyle = 'hsl(0,0%,50%)'; J.g.globalAlpha = 0.55; J.g.fillRect(0, 0, S, S);
    this._mw = { canvas: J.c, x: J.x, z: J.z, minX: J.x - R, maxX: J.x + R, minZ: J.z - R, maxZ: J.z + R };
    this._mwJob = null;
  }

  update(dt, camera, focus) {
    super.update(dt, camera, focus);
    if (this._mwJob) this._mwStep();
    if (this._ready && this._aptTick % 5 === 0) this._updateBackdrop((camera || this.camera).position);
  }
}
