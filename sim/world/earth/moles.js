// Breakwaters, groynes and piers. They are 3 to 20 m wide, far below the 40 m cells of the heights and the land cover, where a
// breakwater was a ladder of single cells sticking out of the sea. moleCells() takes those cells out of the land when a tile is
// loaded (tiles.js), Moles builds the real outlines (molesData.js, OpenStreetMap) cell by cell around the camera (osm.js).
import * as THREE from 'three';
import { extendStandard } from '../shaderlib.js';
import { MOLES } from './molesData.js';

const MU = 524288, KIND = { pier: 0, floating: 1, mole: 2 };
// the points of a record in metres from the north-west corner of the tile
const points = (m, r) => { const P = []; let u = 0, v = 0; for (let i = 2; i < m.length; i += 2) { u += m[i]; v += m[i + 1]; P.push([u / MU * r.w, v / MU * r.h]); } return P; };
const lengthOf = (P) => { let s = 0; for (let i = 1; i < P.length; i++) s += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return s; };

// What the land cover of a tile (lb = its raw planes, plane 3 = water) holds because of breakwaters and piers:
//   land   cells to turn into water: along a breakwater or a long pier the land that is nowhere three cells wide and does not touch
//          the shore, and the crumbs of a few cells out in the water around them (moored boats)
//   photo  the open water around them, where the satellite photo shows them a few cells off their place in the maps: no photo there
//          (terrain.js). Not next to land that stays, it needs the photo for its outline
export function moleCells(tile, lb) {
  const cut = new Set(), photo = new Set(), out = { land: cut, photo }, L = MOLES[tile.name]; if (!L) return out;
  const LN = tile.LN, W = 3 * LN * LN, sx = tile.rect.w / LN, sz = tile.rect.h / LN, memo = new Map(), size = new Map(), near = new Set();
  const land = (i, j) => i >= 0 && j >= 0 && i < LN && j < LN && lb[W + i * LN + j] < 128;
  const solid = (i, j) => { // part of a piece of land at least three cells wide
    if (!land(i, j)) return false;
    const q = i * LN + j; let s = memo.get(q); if (s !== undefined) return s; s = false;
    for (let a = -2; a <= 0 && !s; a++) for (let b = -2; b <= 0 && !s; b++) { s = true; for (let y = 0; y < 3 && s; y++) for (let x = 0; x < 3; x++) if (!land(i + a + y, j + b + x)) { s = false; break; } }
    memo.set(q, s); return s;
  };
  const around = (i, j, f) => { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (f(i + a, j + b)) return true; return false; };
  const crumb = (i, j) => { // an islet of at most 5 cells
    const q0 = i * LN + j; if (size.has(q0)) return size.get(q0);
    const S = new Set([q0]), st = [[i, j]]; let ok = true;
    while (st.length && ok) { const [y, x] = st.pop(); around(y, x, (a, b) => { const q = a * LN + b; if (land(a, b) && !S.has(q)) { S.add(q); st.push([a, b]); if (S.size > 5) ok = false; } return !ok; }); }
    for (const q of S) size.set(q, ok); return ok;
  };
  for (const m of L) {
    const kind = m[0] & 3; if (kind === KIND.floating) continue;
    const P = points(m, tile.rect), mole = kind === KIND.mole; if (!mole && lengthOf(P) < 60) continue;
    const hw = m[0] & 4 ? 0 : m[1] / 20 || 3, R = (mole ? 48 : 36) + hw, F = 80 + hw; if (m[0] & 4) P.push(P[0]);
    for (let k = 1; k < P.length; k++) {
      const dx = P[k][0] - P[k - 1][0], dz = P[k][1] - P[k - 1][1], n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 14));
      for (let s = 0; s <= n; s++) {
        const x = P[k - 1][0] + dx * s / n, z = P[k - 1][1] + dz * s / n;
        for (let i = Math.max(0, Math.floor((z - F) / sz)); i <= Math.min(LN - 1, (z + F) / sz); i++) for (let j = Math.max(0, Math.floor((x - F) / sx)); j <= Math.min(LN - 1, (x + F) / sx); j++) {
          const q = i * LN + j, d = Math.hypot((j + 0.5) * sx - x, (i + 0.5) * sz - z); if (d > F) continue; near.add(q);
          if (!cut.has(q) && land(i, j) && ((d < R && !around(i, j, solid)) || crumb(i, j))) cut.add(q);
        }
      }
    }
  }
  for (const q of near) if (!around(Math.floor(q / LN), q % LN, (i, j) => land(i, j) && !cut.has(i * LN + j))) photo.add(q);
  return out;
}

const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
const areaOf = (R) => { let a = 0; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
// a strip of half width hw along a line, as an outline
function strip(P, hw) {
  const A = [], B = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[Math.min(P.length - 1, i + 1)]; let nx = 0, nz = 0;
    for (const [p, q] of [[a, b], [b, c]]) { const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz); if (l > 1e-6) { nx += dz / l; nz -= dx / l; } }
    const l = Math.hypot(nx, nz) || 1, k = hw * Math.min(1.6, 2 / l) / l; A.push([b[0] + nx * k, b[1] + nz * k]); B.push([b[0] - nx * k, b[1] - nz * k]);
  }
  return A.concat(B.reverse());
}
// corners no closer than 0.05 m, turned so that the outside is on the right
function tidy(R) { const o = R.filter((p, i) => { const q = R[(i + 1) % R.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05; }); if (areaOf(o) < 0) o.reverse(); return o; }
function divide(R, step) { const o = []; for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length], n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let s = 0; s < n; s++) o.push([p[0] + (q[0] - p[0]) * s / n, p[1] + (q[1] - p[1]) * s / n]); } return o; }
// outward direction in every corner
function outward(R) {
  return R.map((b, i) => { const a = R[(i + R.length - 1) % R.length], c = R[(i + 1) % R.length]; let nx = 0, nz = 0; for (const [p, q] of [[a, b], [b, c]]) { const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1; nx += dz / l; nz -= dx / l; } const l = Math.hypot(nx, nz) || 1; return [nx / l, nz / l]; });
}

const WOOD = 0, CONCRETE = 1, ROCK = 2, POST = 3;
class Mesher {
  constructor() { this.p = []; this.n = []; this.m = []; }
  tri(a, b, c, k, d) { // (counter-clockwise seen from outside); d = direction of the planks
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z); if (l < 1e-7) return; x /= l; y /= l; z /= l;
    for (const q of [a, b, c]) { this.p.push(q[0], q[1], q[2]); this.n.push(x, y, z); this.m.push(k, q[0] * d[0] + q[2] * d[1], q[2] * d[0] - q[0] * d[1]); }
  }
  quad(a, b, c, e, k, d) { this.tri(a, b, c, k, d); this.tri(a, c, e, k, d); }
  // walls between two rings of corners [x, z] at the heights y0 (below) and y1 (above): numbers or lists
  wall(A, B, y0, y1, k, d) { const n = A.length, Y = (y, i) => (typeof y === 'number' ? y : y[i]); for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.quad([A[i][0], Y(y0, i), A[i][1]], [B[i][0], Y(y1, i), B[i][1]], [B[j][0], Y(y1, j), B[j][1]], [A[j][0], Y(y0, j), A[j][1]], k, d); } }
  top(R, y, k, d) {
    const V = R.map((p) => new THREE.Vector2(p[0], p[1])), Y = (i) => (typeof y === 'number' ? y : y[i]); let T; try { T = THREE.ShapeUtils.triangulateShape(V, []); } catch { return; }
    for (const [a, b, c] of T) { const s = (R[b][0] - R[a][0]) * (R[c][1] - R[a][1]) - (R[b][1] - R[a][1]) * (R[c][0] - R[a][0]), q = (i) => [R[i][0], Y(i), R[i][1]]; if (s > 0) this.tri(q(a), q(c), q(b), k, d); else this.tri(q(a), q(b), q(c), k, d); }
  }
  post(x, z, r, y0, y1, d) { const R = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b]) => [x + a * d[0] - b * d[1], z + a * d[1] + b * d[0]]); this.wall(R, R, y0, y1, POST, d); }
}

export class Moles {
  constructor(osm) {
    this.osm = osm; this.range = osm.q === 'low' ? 7000 : 13000;
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    extendStandard(this.mat, { key: 'moles', vertexPars: 'attribute vec3 aM; varying vec3 vM;', vertexMain: 'vM = aM;',
      fragPars: `varying vec3 vM; uniform sampler2D uNoise; vec3 mTilt = vec3(0.0);
        vec2 mH2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }`,
      color: `{
        float px = max(length(dFdx(vWPos)), length(dFdy(vWPos))); vec3 c; vec4 n1 = texture(uNoise, vWPos.xz * 0.013), n2 = texture(uNoise, vWPos.xz * 0.11 + vWPos.y * 0.07);
        if (vM.x < 0.5) { // boards across the pier, a gap every 16 cm
          float b = vM.y / 0.16, f = abs(fract(b) - 0.5) * 2.0; c = vec3(0.30, 0.255, 0.20) * (0.75 + 0.5 * mix(0.5, mH2(vec2(floor(b), 3.0)).x, clamp(0.12 / px, 0.0, 1.0))) * mix(0.93, mix(0.35, 1.0, smoothstep(1.0, 0.8, f)), clamp(0.05 / px, 0.0, 1.0));
        } else if (vM.x < 1.5) { // concrete, joints every 6 m
          vec2 j = abs(fract(vM.yz / 6.0) - 0.5) * 12.0; float e = min(6.0 - max(j.x, 0.0), 6.0 - max(j.y, 0.0)); c = vec3(0.35, 0.335, 0.305) * mix(1.0, 0.72 + 0.28 * smoothstep(0.0, 0.05 + px, e), clamp(0.15 / px, 0.0, 1.0));
        } else if (vM.x < 2.5) { // boulders of 1 to 2 m
          vec2 g = vec2(vWPos.x + vWPos.y * 0.6, vWPos.z - vWPos.y * 0.6) / 1.7, i = floor(g), f = g - i; float d1 = 9.0, d2 = 9.0; vec2 id = i, at = vec2(0.0);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)), q = o + 0.15 + 0.7 * mH2(i + o) - f; float d = dot(q, q); if (d < d1) { d2 = d1; d1 = d; id = i + o; at = q; } else if (d < d2) d2 = d; }
          float near = clamp(0.6 / px, 0.0, 1.0), gap = smoothstep(0.02, 0.22, sqrt(d2) - sqrt(d1)); c = vec3(0.335, 0.32, 0.295) * mix(0.8, (0.7 + 0.6 * mH2(id + 7.0).x) * mix(0.28, 1.0, gap), near);
          mTilt = vec3(-at.x, 0.0, -at.y) * 1.1 * near;
        } else c = vec3(0.15, 0.125, 0.10); // posts
        c *= 0.8 + 0.25 * n1.r + 0.25 * n2.g;
        float wet = smoothstep(0.75, 0.2, vWPos.y + 0.35 * (n2.r - 0.5)); c = mix(c, c * vec3(0.33, 0.37, 0.28), wet * step(vWPos.y, 3.0)); // weed and water line of the sea
        diffuseColor.rgb = c;
      }`,
      normal: 'normal = normalize(normal + (viewMatrix * vec4(mTilt, 0.0)).xyz);' });
  }

  // the records of a tile by road cell (16 x 16 per tile)
  index(e) {
    e.mol = new Map(); const r = e.tile.rect;
    for (const m of MOLES[e.tile.name] || []) { const k = Math.max(0, Math.min(15, Math.floor(m[3] / MU * 16))) * 16 + Math.max(0, Math.min(15, Math.floor(m[2] / MU * 16))); if (!e.mol.has(k)) e.mol.set(k, { list: [], mesh: null, x: r.x0 + (k % 16 + 0.5) * r.w / 16, z: r.z0 + ((k >> 4) + 0.5) * r.h / 16 }); e.mol.get(k).list.push(m); }
  }

  update(e, cam, want) {
    if (!e.mol) this.index(e);
    const hw = e.tile.rect.w / 32, hh = e.tile.rect.h / 32, high = Math.max(0, cam.y - 1500);
    for (const c of e.mol.values()) {
      const d = Math.hypot(Math.max(0, Math.abs(cam.x - c.x) - hw), Math.max(0, Math.abs(cam.z - c.z) - hh), high);
      if (!c.mesh) { if (d < this.range) want.push({ d: d + 200, fn: () => { c.mesh = this.build(e, c); this.osm.group.add(c.mesh); } }); continue; }
      if (d > this.range * 1.4) { c.mesh.geometry.dispose(); c.mesh.removeFromParent(); c.mesh = null; continue; }
      c.mesh.visible = d < this.range * 1.1; c.mesh.castShadow = d < 500 && cam.y < 400;
    }
  }
  drop(e) { for (const c of e.mol?.values() || []) if (c.mesh) { c.mesh.geometry.dispose(); c.mesh.removeFromParent(); c.mesh = null; } }

  build(e, c) {
    const M = new Mesher(), t = e.tile, r = t.rect, ox = r.x0 - c.x, oz = r.z0 - c.z;
    for (const m of c.list) {
      const kind = m[0] & 3, ring = !!(m[0] & 4), P = points(m, r); let lake = Infinity;
      for (const p of P) lake = Math.min(lake, t.heightAt(r.x0 + p[0], r.z0 + p[1]));
      const y0 = lake > 4 ? lake : 0, L = lengthOf(P); for (const p of P) { p[0] += ox; p[1] += oz; }
      const w = m[1] / 10 || (kind === KIND.mole ? 7 + Math.min(6, L / 150) : 2.4 + Math.min(5, L / 60)), R = tidy(ring ? P : strip(P, w / 2)); if (R.length < 3) continue;
      const A = areaOf(R); let per = 0, best = 0, d = [1, 0]; // the longest side gives the direction of boards and joints
      for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); per += l; if (l > best) { best = l; d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; } }
      const wide = 2 * A / per;
      if (kind === KIND.mole) {
        const Q = divide(R, 4.5), N = outward(Q), inset = Math.min(3.2, 0.3 * wide), H = Math.min(2.6, 1.1 + wide * 0.12), J = (i, k) => hash(Q[i][0] + k, Q[i][1] - k) - 0.5;
        const R0 = Q.map((p, i) => [p[0] + N[i][0] * 3, p[1] + N[i][1] * 3]), R1 = Q.map((p, i) => [p[0] + N[i][0] * J(i, 1) * 1.8, p[1] + N[i][1] * J(i, 1) * 1.8]), R2 = Q.map((p, i) => [p[0] - N[i][0] * inset, p[1] - N[i][1] * inset]);
        M.wall(R0, R1, y0 - 2.6, Q.map((p, i) => y0 + 0.7 + J(i, 2) * 0.9), ROCK, d); M.wall(R1, R2, Q.map((p, i) => y0 + 0.7 + J(i, 2) * 0.9), y0 + H, ROCK, d); M.top(R2, y0 + H, wide > 6 ? CONCRETE : ROCK, d);
      } else if (kind === KIND.pier && ring && A > 400 && !(m[0] & 8)) { M.wall(R, R, y0 - 3, y0 + 1.5, CONCRETE, d); M.top(R, y0 + 1.5, CONCRETE, d); }
      else {
        const k = m[0] & 8 || !ring || A < 160 ? WOOD : CONCRETE, y = y0 + (kind === KIND.floating ? 0.55 : 1.2); M.wall(R, R, y - 0.42, y, k === WOOD ? POST : CONCRETE, d); M.top(R, y, k, d);
        if (kind === KIND.pier) { const Q = divide(R, 6.5), N = outward(Q); for (let i = 0; i < Q.length; i++) M.post(Q[i][0] - N[i][0] * 0.35, Q[i][1] - N[i][1] * 0.35, 0.15, y0 - 3, y - 0.3, d); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(M.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(M.n, 3)); g.setAttribute('aM', new THREE.Float32BufferAttribute(M.m, 3)); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.mat); mesh.name = 'moles'; mesh.position.set(c.x, 0, c.z); mesh.receiveShadow = true; return mesh;
  }
}
