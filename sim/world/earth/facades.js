// Close-up geometry of the ordinary OSM buildings (docs/EARTH_WORLD.md "Buildings close up"). The boxes of osm.js stay as they
// are; within uNearB metres of the camera merged add-on meshes (96 m blocks, one draw call each) bring what a facade shader
// cannot: balconies with slabs, parapets, railings or glazed-in fronts, eaves, roof parapets, stair heads, chimneys, solar
// water heaters, tanks, dishes, AC units and shop awnings. The bay rules are integer copies of BLD_COLOR in osm.js, so the
// balconies stand exactly in front of the painted balcony doors. No free data has the real facades: this is typical, not 1:1.
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';

const BS = 96; // block size, m
const lin = (r, g, b) => [r ** 2.2, g ** 2.2, b ** 2.2];
const WALL = [lin(0.80, 0.78, 0.73), lin(0.81, 0.74, 0.60), lin(0.79, 0.67, 0.48), lin(0.79, 0.63, 0.53), lin(0.66, 0.65, 0.62), lin(0.56, 0.58, 0.59), lin(0.70, 0.71, 0.71), lin(0.74, 0.70, 0.62)];
const AWN = [lin(0.62, 0.12, 0.10), lin(0.12, 0.30, 0.20), lin(0.78, 0.74, 0.64), lin(0.15, 0.22, 0.42), lin(0.72, 0.45, 0.12)];
const fr = (x) => x - Math.floor(x);
// material kinds: 0 painted, 1 bar railing (cut out), 2 glazing, 3 solar collector, 4 striped awning, 5 roof tiles
const T = { PAINT: 0, RAIL: 1, GLASS: 2, SOLAR: 3, AWNING: 4, TILE: 5 };

// (growing typed arrays, used again for the next block)
const ROOM = { P: new Float32Array(12 * 4096), N: new Float32Array(12 * 4096), C: new Float32Array(16 * 4096), U: new Float32Array(8 * 4096) };
class Buf {
  constructor() { this.n = 0; }
  get full() { return { P: ROOM.P.slice(0, this.n * 12), N: ROOM.N.slice(0, this.n * 12), C: ROOM.C.slice(0, this.n * 16), U: ROOM.U.slice(0, this.n * 8) }; }
  // quad a b c d (counter-clockwise from outside), normal n, colour, kind, size in metres for the pattern coordinates
  q(a, b, c, d, n, col, t = 0, w = 1, h = 1) {
    let p = this.n * 12, k = this.n * 16; const u = this.n++ * 8;
    if (p + 12 > ROOM.P.length) for (const q in ROOM) { const o = ROOM[q]; ROOM[q] = new Float32Array(o.length * 2); ROOM[q].set(o); }
    const { P, N, C, U } = ROOM;
    P[p] = a[0]; P[p + 1] = a[1]; P[p + 2] = a[2]; P[p + 3] = b[0]; P[p + 4] = b[1]; P[p + 5] = b[2]; P[p + 6] = c[0]; P[p + 7] = c[1]; P[p + 8] = c[2]; P[p + 9] = d[0]; P[p + 10] = d[1]; P[p + 11] = d[2];
    for (let i = 0; i < 4; i++, p += 3, k += 4) { N[p] = n[0]; N[p + 1] = n[1]; N[p + 2] = n[2]; C[k] = col[0]; C[k + 1] = col[1]; C[k + 2] = col[2]; C[k + 3] = t; }
    U[u] = 0; U[u + 1] = 0; U[u + 2] = w; U[u + 3] = 0; U[u + 4] = w; U[u + 5] = h; U[u + 6] = 0; U[u + 7] = h;
  }
}

export class NearFacades {
  constructor(osm, igpu) {
    this.osm = osm; this.blocks = new Map();
    this.R = osm.q === 'low' ? 0 : igpu ? 320 : 600;
    this.group = new THREE.Group(); this.group.name = 'earth-near-facades'; osm.group.add(this.group);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide, forceSinglePass: true });
    extendStandard(m, {
      key: 'earth-near-bld', vertexPars: 'attribute vec4 aC; attribute vec2 aU; varying vec4 vC4; varying vec2 vU2;', vertexMain: 'vC4 = aC; vU2 = aU;',
      fragPars: /* glsl */ 'uniform sampler2D uNoise; varying vec4 vC4; varying vec2 vU2;\nfloat rgh2;',
      color: /* glsl */ `
        int kd = int(vC4.w + 0.5); vec3 cc = vC4.rgb; rgh2 = 0.88; vec3 em2 = vec3(0.0); float fwx = max(fwidth(vU2.x), fwidth(vU2.y));
        if (kd == 1) { float p = 0.12, f = abs(fract(vU2.x / p) - 0.5) * p, cov = 1.0 - smoothstep(0.03, 0.07, fwx); if (cov > 0.4 ? f > 0.014 + fwx * 0.4 && vU2.y > 0.05 && vU2.y < 0.93 : hash12(floor(gl_FragCoord.xy)) > 0.42) discard; rgh2 = 0.5; }
        else if (kd == 2) { float s = max(step(abs(fract(vU2.x / 0.8) - 0.5), 0.045), 1.0 - step(0.06, vU2.y)); float nr = 1.0 - smoothstep(0.1, 0.4, fwx); vec3 vd = normalize(vWPos - cameraPosition), n0 = normalize(cross(dFdx(vWPos), dFdy(vWPos))); n0 *= -sign(dot(n0, vd)); vec3 rd = reflect(vd, n0); float F = 0.05 + 0.95 * pow(1.0 - clamp(-dot(vd, n0), 0.0, 1.0), 5.0); cc = mix(cc, vec3(0.7, 0.7, 0.68), s * nr); em2 = skyColor(normalize(vec3(rd.x, max(rd.y, 0.05), rd.z))) * (0.08 + F) * 0.6 * (1.0 - s * nr); rgh2 = 0.2; }
        else if (kd == 3) { float g = max(step(abs(fract(vU2.x) - 0.5), 0.02), step(abs(fract(vU2.y) - 0.5), 0.02)); cc = mix(cc, vec3(0.3), g * (1.0 - smoothstep(0.03, 0.2, fwx))); rgh2 = 0.25; }
        else if (kd == 4) { cc = mix(cc, vec3(0.62, 0.60, 0.55), step(0.5, fract(vU2.x / 0.5)) * (1.0 - smoothstep(0.15, 0.5, fwx))); }
        else if (kd == 5) { cc *= 1.0 - 0.18 * step(fract(vU2.y / 0.36), 0.2) * (1.0 - smoothstep(0.06, 0.25, fwx)); }
        else cc *= 0.9 + 0.2 * texture(uNoise, vWPos.xz / 9.0 + vWPos.y / 7.0).r;
        diffuseColor.rgb = cc;`,
      rough: 'roughnessFactor = rgh2;', emissive: 'totalEmissiveRadiance += em2;',
    });
    this.mat = m; this.tick = 0;
  }

  // buildings of a cell sorted into blocks (once per cell, only for cells near the camera)
  _grid(cell) {
    if (cell.grid) return cell.grid;
    const g = cell.grid = new Map(), add = (x, z, it) => { const k = Math.floor(x / BS) + ':' + Math.floor(z / BS); let l = g.get(k); if (!l) g.set(k, l = []); l.push(it); };
    if (cell.mesh) { const A = cell.mesh.geometry.attributes.iA.array; for (let i = 0; i < cell.n; i++) add(A[i * 4] + cell.o[0], A[i * 4 + 2] + cell.o[2], i); }
    for (const p of cell.polys || []) if (p.pts) { let x = 0, z = 0; for (const q of p.pts) { x += q.x; z += q.y; } add(x / p.pts.length, z / p.pts.length, p); }
    return g;
  }

  update(cam, night, t0) {
    const R = this.R; if (!R) return;
    this.osm.bldMat.userData.uniforms.uNearB.value = this.osm.polyMat.userData.uniforms.uNearB.value = R;
    if (this.tick++ % 6 && !this.busy) return;
    this.busy = false;
    const x0 = Math.floor((cam.x - R) / BS), x1 = Math.floor((cam.x + R) / BS), z0 = Math.floor((cam.z - R) / BS), z1 = Math.floor((cam.z + R) / BS), want = [];
    const gy = this.osm.world.terrainHeight(cam.x, cam.z);
    if (cam.y - Math.max(0, gy) < R * 1.1) for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const d = Math.hypot((i + 0.5) * BS - cam.x, (j + 0.5) * BS - cam.z); if (d < R + BS * 0.5) { const k = i + ':' + j, b = this.blocks.get(k); if (!b) want.push([d, k, i, j]); else b.seen = this.tick; } }
    for (const [k, b] of this.blocks) { if (b.seen !== this.tick) { const d = Math.hypot(b.x - cam.x, b.z - cam.z, Math.max(0, cam.y - b.y)); if (d > R * 1.35) { if (b.mesh) { this.group.remove(b.mesh); b.mesh.geometry.dispose(); } this.blocks.delete(k); continue; } } if (b.mesh) { const d = Math.hypot(b.x - cam.x, b.z - cam.z, cam.y - b.y); b.mesh.visible = d < R * 1.15; b.mesh.castShadow = d < 200 && cam.y - b.y < 110; } }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, k, i, j] of want) {
      if (performance.now() - t0 > this.osm.budget) { this.busy = true; break; }
      const b = this._build(k, i, j); if (!b) { this.busy = true; continue; } b.seen = this.tick; this.blocks.set(k, b); if (b.mesh) this.group.add(b.mesh);
    }
  }

  _build(key, bi, bj) {
    const cx = (bi + 0.5) * BS, cz = (bj + 0.5) * BS, osm = this.osm, list = [];
    for (const e of osm.tiles.values()) {
      if (!e.data) continue; const r = e.tile.rect; if (cx + BS < r.x0 || cx - BS > r.x0 + r.w || cz + BS < r.z0 || cz - BS > r.z0 + r.h) continue;
      const a0 = Math.max(0, Math.floor((cx - BS / 2 - r.x0) / e.bw)), a1 = Math.min(63, Math.floor((cx + BS / 2 - r.x0) / e.bw)), b0 = Math.max(0, Math.floor((cz - BS / 2 - r.z0) / e.bh)), b1 = Math.min(63, Math.floor((cz + BS / 2 - r.z0) / e.bh));
      for (let iz = b0; iz <= b1; iz++) for (let ix = a0; ix <= a1; ix++) { const k = iz * 64 + ix, c = e.blds.get(k); if (!c) { if (e.data.bld.off[k + 1] > e.data.bld.off[k]) return null; continue; } const l = this._grid(c).get(key); if (l) list.push([c, l]); }
    }
    const res = { x: cx, z: cz, y: 0, mesh: null }; if (!list.length) return res;
    const B = new Buf(); let oy = null;
    for (const [c, l] of list) for (const it of l) {
      if (typeof it === 'number') {
        const g = c.mesh.geometry.attributes, A = g.iA.array, S = g.iB.array, C = g.iC.array, o = it * 4;
        const x = A[o] + c.o[0] - cx, y = A[o + 1] + c.o[1], z = A[o + 2] + c.o[2] - cz, an = A[o + 3], w = S[o], d = S[o + 1], h = S[o + 2], rt = S[o + 3];
        if (oy == null) oy = y;
        const ca = Math.cos(an), sa = Math.sin(an), W = (lx, lz) => [x + ca * lx + sa * lz, z - sa * lx + ca * lz];
        this._bld(B, [W(-w / 2, d / 2), W(w / 2, d / 2), W(w / 2, -d / 2), W(-w / 2, -d / 2)], y - oy, h, { wall: C[o], kind: C[o + 3], seed: C[o + 2], rt, w, d, W, rect: true, ca, sa });
      } else { if (oy == null) oy = it.y; const pts = it.pts.map((p) => [p.x - cx, p.y - cz]); this._bld(B, pts, it.y - oy, it.h, { wall: it.kind === 5 ? 5 : it.wall, kind: -1, seed: it.seed, rt: 0, rect: false }); }
    }
    res.y = oy; if (!B.n) return res;
    const g = new THREE.BufferGeometry(), nq = B.n, V = B.full, I = new Uint32Array(nq * 6); for (let i = 0; i < nq; i++) { const a = i * 4, k = i * 6; I[k] = I[k + 3] = a; I[k + 1] = a + 1; I[k + 2] = I[k + 4] = a + 2; I[k + 5] = a + 3; }
    g.setAttribute('position', new THREE.BufferAttribute(V.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(V.N, 3)); g.setAttribute('aC', new THREE.BufferAttribute(V.C, 4)); g.setAttribute('aU', new THREE.BufferAttribute(V.U, 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere();
    const m = res.mesh = new THREE.Mesh(g, this.mat); m.position.set(cx, oy, cz); m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld(true); m.receiveShadow = true;
    return res;
  }

  _bld(B, ring, y, h, o) {
    const { wall, kind, seed, rt } = o, office = wall > 4.5 && wall < 5.5, indus = wall > 5.5, shed = kind > 5.5 && kind < 6.5, house = kind > 6.5 || (h < 8.5 && !office), flat = !office && !indus && !house && kind < 2.5, si = Math.floor(seed * 1000 + 0.5);
    const k7 = 0.9 + 0.2 * fr(seed * 7.31), WC = (WALL[wall] || WALL[0]).map((c) => c * k7), white = [0.62, 0.61, 0.58], conc = [0.36, 0.35, 0.33];
    let rs = si * 9301 + 49297; const rnd = () => ((rs = (rs * 9301 + 49297) % 233280) / 233280);
    const n = ring.length, fk = fr(seed * 9.7), acc = fk < 0.17 ? [0.72, 0.60, 0.52] : fk < 0.32 ? [0.66, 0.70, 0.76] : [1.12, 1.12, 1.12], BC = fk < 0.45 ? WC.map((c, i) => c * acc[i]) : fr(seed * 3.3) < 0.5 ? WC.map((c) => Math.min(0.72, c * 1.15)) : WC;
    const style = Math.floor(fr(seed * 41.7) * 4); // 0/1 solid parapet, 2 bar railing, 3 low parapet + railing
    if (flat || house) for (let e = 0; e < n; e++) {
      const a = ring[e], b = ring[(e + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 2.2) continue;
      const r = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], N = [-r[1], r[0]], P = (u, yy, d) => [a[0] + r[0] * u + N[0] * d, y + yy, a[1] + r[1] * u + N[1] * d];
      const nF3 = [N[0], 0, N[1]], up = [0, 1, 0], dn = [0, -1, 0], l3 = [-r[0], 0, -r[1]], r3 = [r[0], 0, r[1]];
      const front = (u0, u1, y0, y1, d, col, t = 0) => B.q(P(u0, y0, d), P(u1, y0, d), P(u1, y1, d), P(u0, y1, d), nF3, col, t, u1 - u0, y1 - y0);
      const side = (u, y0, y1, d0, d1, nn, col, t = 0) => B.q(P(u, y0, d0), P(u, y0, d1), P(u, y1, d1), P(u, y1, d0), nn, col, t, Math.abs(d1 - d0), y1 - y0);
      const lid = (u0, u1, yy, d0, d1, nn, col) => B.q(P(u0, yy, d1), P(u1, yy, d1), P(u1, yy, d0), P(u0, yy, d0), nn, col, 0, u1 - u0, d1 - d0);
      const box = (u0, u1, y0, y1, d0, d1, col) => { front(u0, u1, y0, y1, d1, col); side(u0, y0, y1, d0, d1, l3, col); side(u1, y0, y1, d0, d1, r3, col); lid(u0, u1, y1, d0, d1, up, col); lid(u0, u1, y0, d0, d1, dn, col); };
      const shortF = o.rect && e % 2 === 1, nb = Math.max(1, Math.floor(L / (house ? 3.9 : 3.4) + 0.5)), bw = L / nb, nFl = Math.floor((h - 0.8) / 3);
      if (flat) for (let c = 0; c < nb; c++) {
        const cs = Math.min(c, nb - 1 - c), balc = !shortF && h > 8 && nb > 1 && (cs + si) % 3 === 0;
        if (balc) for (let f = 1; f < nFl; f++) {
          const u0 = (c + 0.05) * bw, u1 = (c + 0.95) * bw, y0 = f * 3 - 0.08, D = 1.25, closed = rnd() < 0.2;
          front(u0, u1, y0 - 0.1, y0 + 0.06, D, conc); lid(u0, u1, y0 + 0.06, 0, D, up, conc); lid(u0, u1, y0 - 0.1, 0, D, dn, white); side(u0, y0 - 0.1, y0 + 0.06, 0, D, l3, conc); side(u1, y0 - 0.1, y0 + 0.06, 0, D, r3, conc);
          const pa = (y1, t, col, q0 = y0 + 0.06) => { front(u0, u1, q0, y1, D, col, t); side(u0, q0, y1, 0, D, l3, col, t); side(u1, q0, y1, 0, D, r3, col, t); };
          if (style < 2 || closed) { pa(y0 + 1.0, 0, BC); if (!closed) { front(u0 + 0.1, u1 - 0.1, y0 + 0.06, y0 + 1.0, D - 0.1, BC); lid(u0, u1, y0 + 1.0, D - 0.12, D + 0.02, up, white); } } else if (style === 2) { pa(y0 + 1.05, T.RAIL, [0.05, 0.05, 0.055]); front(u0, u1, y0 + 1.03, y0 + 1.09, D + 0.02, [0.05, 0.05, 0.055]); } else { pa(y0 + 0.5, 0, BC); pa(y0 + 1.05, T.RAIL, [0.14, 0.14, 0.145], y0 + 0.5); front(u0, u1, y0 + 1.02, y0 + 1.08, D + 0.02, [0.14, 0.14, 0.145]); lid(u0, u1, y0 + 0.5, D - 0.1, D + 0.02, up, white); }
          if (closed) pa(y0 + 2.86, T.GLASS, [0.06, 0.065, 0.07], y0 + 1.0);
          else if (rnd() < 0.12) box(u0 + 0.25, u0 + 1.0, y0 + 0.2, y0 + 0.75, 0.02, 0.34, [0.6, 0.6, 0.58]);
        } else if (h > 8) for (let f = 1; f < nFl; f++) if (rnd() < 0.09 && !(shortF && (c + si) % 2 === 1)) { const u = (c + 0.5) * bw + 0.23 * bw + 0.1, y0 = f * 3 + 0.35; box(Math.min(u, L - 0.9), Math.min(u + 0.8, L - 0.1), y0, y0 + 0.55, 0.03, 0.33, [0.6, 0.6, 0.58]); }
      }
      if (flat && kind < 1.5 && h > 11) { // shop awnings, entrance canopy
        for (let c = 0; c < nb; c += 2) if (rnd() < 0.42) { const u0 = c * bw + 0.15, u1 = Math.min(nb, c + 2) * bw - 0.15, col = AWN[Math.floor(rnd() * 5)], t = rnd() < 0.4 ? T.AWNING : 0, nn = [N[0] * 0.4, 0.9, N[1] * 0.4], yb = 2.22; B.q(P(u0, yb - 0.35, 1.5), P(u1, yb - 0.35, 1.5), P(u1, yb + 0.03, 0.03), P(u0, yb + 0.03, 0.03), nn, col, t, u1 - u0, 1.5); front(u0, u1, yb - 0.55, yb - 0.35, 1.5, col, t); }
      }
      if (rt < 0.5 && !house || (rt < 0.5 && h > 5)) { // roof parapet with coping
        const ph = house ? 0.5 : 0.9, q = 0.22; front(0, L, h - 0.02, h + ph, 0, WC); B.q(P(L - q, h, -q), P(q, h, -q), P(q, h + ph, -q), P(L - q, h + ph, -q), [-N[0], 0, -N[1]], WC, 0, L, ph); B.q(P(-0.05, h + ph, 0.06), P(L + 0.05, h + ph, 0.06), P(L - q, h + ph, -q - 0.05), P(q, h + ph, -q - 0.05), up, white, 0, L, 0.3); front(-0.05, L + 0.05, h + ph - 0.09, h + ph, 0.06, white);
      } else if (o.rect && rt > 0.5 && rt < 2.5) { // soffit + fascia of the overhanging eaves
        const rh = rt < 1.5 ? Math.min(o.d * 0.26, 6) : Math.min(o.d * 0.34, 6.5), gable = rt > 1.5, ov = gable && e % 2 === 1 ? 0.22 : 0.55, ye = h - 0.55 * rh / (0.5 * o.d) + 0.03; if (!(gable && e % 2 === 1)) { const ex = gable ? 0.22 : 0.55; B.q(P(-ex, ye - 0.14, 0), P(L + ex, ye - 0.14, 0), P(L + ex, ye - 0.14, ov), P(-ex, ye - 0.14, ov), dn, white, 0, L, ov); front(-ex, L + ex, ye - 0.16, ye + 0.02, ov, [0.25, 0.2, 0.16]); front(-ex, L + ex, ye - 0.08, ye + 0.05, ov + 0.1, [0.5, 0.5, 0.48]); }
      }
      if (rnd() < 0.55) { const u = 0.18; front(u, u + 0.1, 0, h, 0.12, [0.5, 0.5, 0.48]); side(u, 0, h, 0.02, 0.12, l3, [0.45, 0.45, 0.43]); side(u + 0.1, 0, h, 0.02, 0.12, r3, [0.45, 0.45, 0.43]); }
    }
    if (shed || !o.rect && !flat) return;
    // --- roof furniture in the building frame (rect) or round the centroid
    const pt = o.rect ? o.W : (() => { let x = 0, z = 0; for (const p of ring) { x += p[0] / n; z += p[1] / n; } return (lx, lz) => [x + lx, z + lz]; })(), ca = o.rect ? o.ca : 1, sa = o.rect ? o.sa : 0, w = o.rect ? o.w : 8, d = o.rect ? o.d : 8;
    const V = (lx, yy, lz) => { const p = pt(lx, lz); return [p[0], y + yy, p[1]]; }, Nn = (a, b, c) => [ca * a + sa * c, b, -sa * a + ca * c];
    const rbox = (x0, y0, z0, x1, y1, z1, col, top = col) => { B.q(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1), Nn(0, 0, 1), col); B.q(V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0), Nn(0, 0, -1), col); B.q(V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), Nn(1, 0, 0), col); B.q(V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0), Nn(-1, 0, 0), col); B.q(V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0), V(x0, y1, z0), [0, 1, 0], top); };
    const cyl = (x, y0, z, rr, y1, col, horiz = 0) => { const K = 8; for (let i = 0; i < K; i++) { const a = i / K * 6.2832, b = (i + 1) / K * 6.2832, c0 = Math.cos(a), s0 = Math.sin(a), c1 = Math.cos(b), s1 = Math.sin(b), cm = Math.cos((a + b) / 2), sm = Math.sin((a + b) / 2); if (horiz) B.q(V(x - horiz, y0 + s0 * rr, z + c0 * rr), V(x + horiz, y0 + s0 * rr, z + c0 * rr), V(x + horiz, y0 + s1 * rr, z + c1 * rr), V(x - horiz, y0 + s1 * rr, z + c1 * rr), Nn(0, sm, cm), col); else { B.q(V(x + s0 * rr, y0, z + c0 * rr), V(x + s1 * rr, y0, z + c1 * rr), V(x + s1 * rr, y1, z + c1 * rr), V(x + s0 * rr, y1, z + c0 * rr), Nn(sm, 0, cm), col); } } if (!horiz) for (let i = 0; i < 4; i++) { const f = (k) => { const a = k / K * 6.2832; return V(x + Math.sin(a) * rr, y1, z + Math.cos(a) * rr); }; if (i < 3) B.q(f(0), f(i * 2 + 1 > 7 ? 7 : i * 2 + 1), f(i * 2 + 2), f(Math.min(7, i * 2 + 3)), [0, 1, 0], col); } };
    // solar water heater: tilted collector facing south, horizontal tank on a stand
    const south = o.rect ? (Math.cos(Math.atan2(sa, ca)) >= 0 ? 1 : -1) : 1; // local +z points south for small angles
    const heater = (x, y0, z) => { const s = south; const n3 = Nn(0, 0.75, 0.66 * s); const a = V(x - 0.95 * s, y0 + 0.25, z + 0.85 * s), b = V(x + 0.95 * s, y0 + 0.25, z + 0.85 * s), c = V(x + 0.95 * s, y0 + 1.3, z - 0.45 * s), e = V(x - 0.95 * s, y0 + 1.3, z - 0.45 * s); B.q(a, b, c, e, n3, [0.012, 0.016, 0.03], T.SOLAR, 2, 1.7); cyl(x, y0 + 1.55, z - 0.7 * s, 0.27, 0, [0.62, 0.62, 0.6], 0.85); for (const q of [-0.8, 0.8]) rbox(x + q - 0.03, y0, z - 0.75 * s - 0.03, x + q + 0.03, y0 + 1.4, z - 0.75 * s + 0.03, [0.3, 0.3, 0.3]); };
    const rh = rt < 0.5 ? 0 : rt < 1.5 ? Math.min(d * 0.26, 6) : rt < 2.5 ? Math.min(d * 0.34, 6.5) : 0;
    if (rt > 2.5 || kind === 3) return;
    if (rh > 0) { // chimneys through the slope, sometimes a heater near the ridge
      const nc = house ? 1 : Math.min(4, 1 + Math.floor(w * d / 140)); for (let i = 0; i < nc; i++) { const lx = (rnd() - 0.5) * w * 0.6, lz = (rnd() < 0.5 ? -1 : 1) * d * (0.1 + 0.18 * rnd()), yr = h + rh * (1 - Math.abs(lz) / (d / 2)); rbox(lx - 0.35, yr - 0.8, lz - 0.28, lx + 0.35, yr + 1.25, lz + 0.28, rnd() < 0.5 ? [0.30, 0.13, 0.08] : WC); rbox(lx - 0.45, yr + 1.25, lz - 0.38, lx + 0.45, yr + 1.35, lz + 0.38, conc); }
      if (rnd() < 0.4) { const lx = (rnd() - 0.5) * w * 0.4, lz = south * d * 0.16, yr = h + rh * (1 - Math.abs(lz) / (d / 2)); heater(lx, yr - 0.35, lz); }
    } else if (!indus) {
      if (w > 9 && d > 8 && h > 8) { const px = (rnd() - 0.5) * (w - 7), pz = (rnd() - 0.5) * (d - 7); rbox(px - 2.1, h, pz - 1.6, px + 2.1, h + 2.6, pz + 1.6, WC, conc); rbox(px - 2.3, h + 2.6, pz - 1.8, px + 2.3, h + 2.75, pz + 1.8, white, conc); if (rnd() < 0.7) cyl(px + 1, h + 2.75, pz, 0.7, h + 4.2, rnd() < 0.5 ? [0.05, 0.16, 0.42] : [0.6, 0.6, 0.57]); }
      if (!office && d > 6 && w > 7) { const m = Math.min(8, 1 + Math.floor(w * d / 90)); for (let i = 0; i < m; i++) { const lx = (rnd() - 0.5) * (w - 4), lz = (rnd() - 0.5) * (d - 4), q = rnd(); if (q < 0.55) heater(lx, h, lz); else if (q < 0.72) cyl(lx, h, lz, 0.55, h + 1.3, rnd() < 0.5 ? [0.05, 0.16, 0.42] : [0.6, 0.6, 0.57]); else if (q < 0.86) { rbox(lx - 0.3, h, lz - 0.3, lx + 0.3, h + 1.7, lz + 0.3, WC); } } }
      if (office) { const m = Math.min(6, 2 + Math.floor(w * d / 200)); for (let i = 0; i < m; i++) { const lx = (rnd() - 0.5) * (w - 5), lz = (rnd() - 0.5) * Math.max(0, d - 4); rbox(lx - 1.4, h + 0.2, lz - 0.9, lx + 1.4, h + 1.8, lz + 0.9, [0.45, 0.46, 0.46], [0.3, 0.3, 0.3]); } }
    }
  }
}
