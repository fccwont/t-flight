// Canvas-generated building textures: facades (with night-window emissive maps), roofs, hangar metal.
// Each facade texture covers 4 floors x 4 bays = 12 m x 12 m (UVs are in units of 12 m).
import * as THREE from 'three';
import { rng } from './noise.js';
import { canvasTexture } from './textures.js';
import { extendStandard } from './shaderlib.js';

export const TILE = 12;

function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function facade(size, opt, seed) {
  const r = rng(seed);
  const c = cv(size, size), e = cv(size, size);
  const g = c.getContext('2d'), ge = e.getContext('2d');
  const fl = opt.floors || 4, bays = opt.bays || 4;
  g.fillStyle = opt.wall; g.fillRect(0, 0, size, size);
  // wall noise / grime
  for (let i = 0; i < size * 3; i++) {
    const a = r() * 0.06;
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * 0.6})`;
    g.fillRect(r() * size, r() * size, 1 + r() * size * 0.05, 1 + r() * size * 0.05);
  }
  ge.fillStyle = '#000'; ge.fillRect(0, 0, size, size);
  const fh = size / fl, bw = size / bays;
  for (let f = 0; f < fl; f++) {
    if (opt.band) { g.fillStyle = opt.band; g.fillRect(0, f * fh + fh * 0.86, size, fh * 0.14); }
    for (let b = 0; b < bays; b++) {
      const x0 = b * bw + bw * (1 - opt.ww) / 2, y0 = f * fh + fh * (1 - opt.wh) * 0.45, w = bw * opt.ww, h = fh * opt.wh;
      const grd = g.createLinearGradient(0, y0, 0, y0 + h);
      grd.addColorStop(0, opt.glassTop || '#6f8796'); grd.addColorStop(1, opt.glassBot || '#2c3a44');
      g.fillStyle = grd; g.fillRect(x0, y0, w, h);
      if (opt.frame) { g.strokeStyle = opt.frame; g.lineWidth = Math.max(1, size / 256); g.strokeRect(x0, y0, w, h); g.beginPath(); g.moveTo(x0 + w / 2, y0); g.lineTo(x0 + w / 2, y0 + h); g.stroke(); }
      if (opt.curtains && r() < 0.5) { g.fillStyle = `rgba(230,220,200,${0.3 + r() * 0.4})`; g.fillRect(x0, y0, w * (0.2 + r() * 0.3), h); }
      // lit windows at night
      if (r() < (opt.lit || 0.35)) {
        const warm = r();
        ge.fillStyle = warm < 0.6 ? `rgb(255,${190 + r() * 40 | 0},${110 + r() * 50 | 0})` : warm < 0.85 ? 'rgb(240,240,220)' : 'rgb(190,215,255)';
        ge.globalAlpha = 0.45 + r() * 0.55;
        ge.fillRect(x0, y0, w, h);
        ge.globalAlpha = 1;
      }
    }
  }
  if (opt.curtain) {
    // curtain wall: vertical mullions over a glass gradient
    const grd = g.createLinearGradient(0, 0, size, size);
    grd.addColorStop(0, '#7f9cb0'); grd.addColorStop(0.5, '#3c5566'); grd.addColorStop(1, '#6d8798');
    g.fillStyle = grd; g.fillRect(0, 0, size, size);
    g.fillStyle = '#c8ccd0';
    for (let b = 0; b <= bays * 2; b++) g.fillRect(b * bw / 2 - 1, 0, Math.max(2, size / 200), size);
    for (let f = 0; f <= fl; f++) g.fillRect(0, f * fh - 2, size, Math.max(3, size / 120));
  }
  return { map: canvasTexture(c), emissiveMap: canvasTexture(e) };
}

function roofTiles(size, base, seed) {
  const r = rng(seed), c = cv(size, size), g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  const rows = 16, cols = 12;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const k = 0.85 + r() * 0.3;
    g.fillStyle = `rgba(${k > 1 ? 255 : 0},${k > 1 ? 255 : 0},${k > 1 ? 255 : 0},${Math.abs(k - 1) * 0.5})`;
    g.fillRect((x + (y % 2) * 0.5) * size / cols, y * size / rows, size / cols - 1, size / rows - 2);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y * size / rows + size / rows - 2, size, 2);
  }
  return canvasTexture(c);
}

function flatRoof(size, seed) {
  const r = rng(seed), c = cv(size, size), g = c.getContext('2d');
  g.fillStyle = '#77777a'; g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * 4; i++) { const k = r() * 60 + 90; g.fillStyle = `rgba(${k},${k},${k + 3},0.35)`; g.fillRect(r() * size, r() * size, 2, 2); }
  g.strokeStyle = 'rgba(40,40,40,0.4)'; g.lineWidth = 2;
  for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0, i * size / 4); g.lineTo(size, i * size / 4); g.stroke(); }
  return canvasTexture(c);
}

function metal(size, col, seed) {
  const r = rng(seed), c = cv(size, size), g = c.getContext('2d');
  g.fillStyle = col; g.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x += size / 48) {
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, size / 96, size);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + size / 96, 0, size / 192, size);
  }
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(80,60,40,${r() * 0.08})`; g.fillRect(r() * size, r() * size, r() * 30, r() * size * 0.5); }
  return canvasTexture(c);
}

// Materials keyed by name. All are world-extended (haze, cloud shadows); windows glow at night.
export function createBuildingMaterials(quality) {
  const S = quality === 'low' ? 256 : 512;
  const mk = (tex, extra = {}) => {
    const m = new THREE.MeshStandardMaterial(Object.assign({ map: tex.map || tex, roughness: 0.85, metalness: 0 }, extra));
    if (tex.emissiveMap) { m.emissiveMap = tex.emissiveMap; m.emissive = new THREE.Color(1, 0.9, 0.75); m.emissiveIntensity = 1.6; }
    extendStandard(m, { emissive: tex.emissiveMap ? 'totalEmissiveRadiance *= uNight;' : '', key: 'bld' + (tex.emissiveMap ? 'E' : '') });
    return m;
  };
  const M = {
    house1: mk(facade(S, { wall: '#d8cfbf', floors: 4, bays: 4, ww: 0.42, wh: 0.5, frame: '#f4f4f0', curtains: true, lit: 0.3 }, 11)),
    house2: mk(facade(S, { wall: '#c9b79c', floors: 4, bays: 4, ww: 0.4, wh: 0.5, frame: '#eeeeea', curtains: true, lit: 0.3 }, 12)),
    house3: mk(facade(S, { wall: '#e9e4da', floors: 4, bays: 5, ww: 0.45, wh: 0.5, frame: '#ffffff', curtains: true, lit: 0.3 }, 13)),
    brick: mk(facade(S, { wall: '#94604a', floors: 4, bays: 4, ww: 0.45, wh: 0.55, frame: '#e0dcd4', band: '#a77a64', curtains: true, lit: 0.35 }, 14)),
    apart: mk(facade(S, { wall: '#bdb6aa', floors: 4, bays: 4, ww: 0.55, wh: 0.55, frame: '#888', band: '#a29d94', curtains: true, lit: 0.45 }, 15)),
    office: mk(facade(S, { wall: '#9aa3a8', floors: 4, bays: 6, ww: 0.8, wh: 0.62, glassTop: '#8fb0c4', glassBot: '#33495a', band: '#d4d7d9', lit: 0.5 }, 16), { roughness: 0.5 }),
    glass: mk(facade(S, { wall: '#5d7584', floors: 4, bays: 6, ww: 0.95, wh: 0.9, curtain: true, lit: 0.55 }, 17), { roughness: 0.25, metalness: 0.3 }),
    industrial: mk(facade(S, { wall: '#a9aaa5', floors: 2, bays: 3, ww: 0.6, wh: 0.25, glassTop: '#556', glassBot: '#334', lit: 0.2 }, 18)),
    roofTile: mk(roofTiles(S, '#8a3d2b', 21)),
    roofTile2: mk(roofTiles(S, '#5b4a44', 22)),
    roofTile3: mk(roofTiles(S, '#3e4247', 23)),
    roofFlat: mk(flatRoof(S, 24)),
    hangar: mk(metal(S, '#b9bec2', 25), { roughness: 0.55, metalness: 0.4 }),
    hangarDoor: mk(metal(S, '#7d8a95', 26), { roughness: 0.6, metalness: 0.4 }),
    concrete: mk(metal(S, '#c8c6c0', 27), { roughness: 0.9 }),
    white: (() => { const m = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 }); extendStandard(m, { key: 'plain' }); return m; })(),
    dark: (() => { const m = new THREE.MeshStandardMaterial({ color: 0x222628, roughness: 0.4, metalness: 0.5 }); extendStandard(m, { key: 'plain' }); return m; })(),
    towerGlass: (() => { const m = new THREE.MeshStandardMaterial({ color: 0x2a4050, roughness: 0.08, metalness: 0.6, emissive: new THREE.Color(0.35, 0.55, 0.45), emissiveIntensity: 1 }); extendStandard(m, { emissive: 'totalEmissiveRadiance *= uNight;', key: 'bldE2' }); return m; })(),
    red: (() => { const m = new THREE.MeshStandardMaterial({ color: 0xc23a2a, roughness: 0.6 }); extendStandard(m, { key: 'plain' }); return m; })(),
    orange: (() => { const m = new THREE.MeshStandardMaterial({ color: 0xff6a10, roughness: 0.7, side: THREE.DoubleSide }); extendStandard(m, { key: 'plain' }); return m; })(),
    metalGrey: (() => { const m = new THREE.MeshStandardMaterial({ color: 0x9a9da0, roughness: 0.45, metalness: 0.7 }); extendStandard(m, { key: 'plain' }); return m; })(),
  };
  return M;
}

// ---- geometry helpers -------------------------------------------------------------------------
// Builds a box (walls with facade UVs in TILE units, optional roof) into arrays. yaw in radians.
export class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.idx = []; }
  get vcount() { return this.p.length / 3; }
  quad(a, b, c, d, n, uva, uvb, uvc, uvd) {
    const i = this.vcount;
    this.p.push(...a, ...b, ...c, ...d);
    this.n.push(...n, ...n, ...n, ...n);
    this.uv.push(...uva, ...uvb, ...uvc, ...uvd);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a, b, c, n, ua, ub, uc) {
    const i = this.vcount;
    this.p.push(...a, ...b, ...c); this.n.push(...n, ...n, ...n); this.uv.push(...ua, ...ub, ...uc);
    this.idx.push(i, i + 1, i + 2);
  }
  // walls of an oriented box: center (x, z), base y0, height h, width w (local x), depth d (local z)
  walls(x, z, y0, w, d, h, yaw, uOff = 0, vOff = 0, tile = TILE, bottomExtra = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (lx, lz, y) => [x + lx * c + lz * s, y, z - lx * s + lz * c];
    const N = (nx, nz) => [nx * c + nz * s, 0, -nx * s + nz * c];
    const yb = y0 - bottomExtra, yt = y0 + h;
    const hw = w / 2, hd = d / 2;
    const v0 = vOff - bottomExtra / tile, v1 = vOff + h / tile;
    const side = (ax, az, bx, bz, nx, nz, len) => {
      const u1 = uOff + len / tile;
      this.quad(P(ax, az, yb), P(bx, bz, yb), P(bx, bz, yt), P(ax, az, yt), N(nx, nz), [uOff, v0], [u1, v0], [u1, v1], [uOff, v1]);
    };
    side(-hw, hd, hw, hd, 0, 1, w);
    side(hw, hd, hw, -hd, 1, 0, d);
    side(hw, -hd, -hw, -hd, 0, -1, w);
    side(-hw, -hd, -hw, hd, -1, 0, d);
  }
  flatRoof(x, z, y, w, d, yaw, tile = 20) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (lx, lz) => [x + lx * c + lz * s, y, z - lx * s + lz * c];
    const hw = w / 2, hd = d / 2;
    this.quad(P(-hw, hd), P(hw, hd), P(hw, -hd), P(-hw, -hd), [0, 1, 0], [0, 0], [w / tile, 0], [w / tile, d / tile], [0, d / tile]);
  }
  // gable roof along local x (ridge parallel to x)
  gableRoof(x, z, y, w, d, rh, yaw, over = 0.4) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const hw = w / 2 + over, hd = d / 2 + over;
    const sl = Math.hypot(hd, rh), ny = hd / sl, nz = rh / sl;
    const N = (nx, nyy, nzz) => [nx * c + nzz * s, nyy, -nx * s + nzz * c];
    const T = 6;
    this.quad(P(-hw, 0, hd), P(hw, 0, hd), P(hw, rh, 0), P(-hw, rh, 0), N(0, ny, nz), [0, 0], [2 * hw / T, 0], [2 * hw / T, sl / T], [0, sl / T]);
    this.quad(P(hw, 0, -hd), P(-hw, 0, -hd), P(-hw, rh, 0), P(hw, rh, 0), N(0, ny, -nz), [0, 0], [2 * hw / T, 0], [2 * hw / T, sl / T], [0, sl / T]);
    return { gable: [P, w / 2, d / 2, rh] };
  }
  gableEnds(x, z, y, w, d, rh, yaw, uOff = 0, vOff = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const N = (nx) => [nx * c, 0, -nx * s];
    const hw = w / 2, hd = d / 2;
    this.tri(P(hw, 0, hd), P(hw, 0, -hd), P(hw, rh, 0), N(1), [uOff, vOff], [uOff + d / TILE, vOff], [uOff + hd / TILE, vOff + rh / TILE]);
    this.tri(P(-hw, 0, -hd), P(-hw, 0, hd), P(-hw, rh, 0), N(-1), [uOff, vOff], [uOff + d / TILE, vOff], [uOff + hd / TILE, vOff + rh / TILE]);
  }
  addGeometry(geo, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(matrix);
    const base = this.vcount;
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(matrix); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
      if (ua) this.uv.push(ua.getX(i), ua.getY(i)); else this.uv.push(0, 0);
      this.idx.push(base + i);
    }
  }
  build() {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.vcount > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// Collection of GeoBuilders keyed by material name -> meshes
export class MeshBatch {
  constructor(materials) { this.M = materials; this.b = {}; }
  get(name) { return this.b[name] || (this.b[name] = new GeoBuilder()); }
  meshes(opts = {}) {
    const out = [];
    for (const [name, gb] of Object.entries(this.b)) {
      const g = gb.build();
      if (!g) continue;
      const m = new THREE.Mesh(g, this.M[name]);
      m.castShadow = opts.cast !== false;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      out.push(m);
    }
    return out;
  }
}
