// Towns (instanced-by-merge buildings with night windows), draped roads, a bridge, forests of instanced
// trees with near/far LOD, and landmarks (lighthouses, radio mast, wind farm, harbour).
import * as THREE from 'three';
import { extendStandard } from './shaderlib.js';
import { MeshBatch } from './facades.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MODE } from './lights.js';
import { rng, hash2, smooth } from './noise.js';
import { ROAD_SPECS, LANDMARKS, inRect } from './layout.js';
import { HALF } from './gen.js';
import { FIELD_CELL, FARM_T0, FARM_T1, hash12, hash22 } from './fields.js';

const DEG = Math.PI / 180;

// ------------------------------------------------------------------ road network
export class Roads {
  constructor(gen, airports) {
    this.gen = gen;
    this.segs = []; // { ax, az, bx, bz, w }
    this.paths = [];
    for (const spec of ROAD_SPECS) {
      const pts = spec.pts;
      const out = [];
      // Catmull-Rom through waypoints, sampled every ~15 m
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const n = Math.max(2, Math.ceil(len / 15));
        for (let k = 0; k < n; k++) {
          const t = k / n, t2 = t * t, t3 = t2 * t;
          const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
          out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
        }
      }
      out.push(pts[pts.length - 1]);
      this.paths.push({ w: spec.w, bridge: !!spec.bridge, pts: out });
      for (let i = 0; i < out.length - 1; i++) this.segs.push({ ax: out[i][0], az: out[i][1], bx: out[i + 1][0], bz: out[i + 1][1], w: spec.w });
    }
    // spatial hash
    this.cell = 250;
    this.grid = new Map();
    this.segs.forEach((s, i) => {
      const x0 = Math.floor(Math.min(s.ax, s.bx) / this.cell), x1 = Math.floor(Math.max(s.ax, s.bx) / this.cell);
      const z0 = Math.floor(Math.min(s.az, s.bz) / this.cell), z1 = Math.floor(Math.max(s.az, s.bz) / this.cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const k = x * 100000 + z;
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(i);
      }
    });
    this.airports = airports;
  }
  // distance to the nearest road edge (negative inside)
  dist(x, z) {
    const k = Math.floor(x / this.cell) * 100000 + Math.floor(z / this.cell);
    let best = 1e9;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = this.grid.get(k + dx * 100000 + dz);
      if (!list) continue;
      for (const i of list) {
        const s = this.segs[i];
        const vx = s.bx - s.ax, vz = s.bz - s.az, l2 = vx * vx + vz * vz;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * vx + (z - s.az) * vz) / l2));
        const d = Math.hypot(x - s.ax - vx * t, z - s.az - vz * t) - s.w / 2;
        if (d < best) best = d;
      }
    }
    return best;
  }

  buildMeshes(tex, materials, lights) {
    const gen = this.gen;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    extendStandard(mat, {
      uniforms: { uAsph: { value: tex.asph }, uNoise: { value: tex.noise } },
      vertexPars: 'attribute vec2 aRd; varying vec2 vRd;',
      vertexMain: 'vRd = aRd;',
      fragPars: 'uniform sampler2D uAsph; uniform sampler2D uNoise; varying vec2 vRd;',
      color: /* glsl */ `
        float dist = length(vWPos - cameraPosition);
        vec3 a = texture(uAsph, vRd.yx / vec2(7.0, 7.0)).rgb * (0.85 + 0.3 * texture(uNoise, vWPos.xz / 97.0).r);
        float w = vRd.y < 0.0 ? 0.0 : 0.0;
        float hw = abs(vRd.x);
        float edge = band(abs(vRd.x), 0.0, 1.0) * 0.0;
        // vRd.x lateral (-1..1 normalised), vRd.y along (m)
        float lane = band(vRd.x, -0.012, 0.012) * band(mod(vRd.y, 12.0), 0.0, 4.0);
        float side = band(abs(vRd.x), 0.86, 0.9);
        a = mix(a, vec3(0.75), clamp(lane + side, 0.0, 1.0) * (1.0 - smoothstep(400.0, 1500.0, dist)));
        // gravel shoulders
        a = mix(a, vec3(0.06, 0.055, 0.045), smoothstep(0.92, 0.98, abs(vRd.x)));
        diffuseColor.rgb = a;`,
      depthBias: 0.997,
      key: 'road',
    });
    const P = [], N = [], R = [], I = [];
    const bridgeBatch = new MeshBatch(materials);
    for (const path of this.paths) {
      const pts = path.pts, w = path.w + 2;
      let along = 0;
      const n = pts.length;
      const h0 = Math.max(gen.surface(pts[0][0], pts[0][1]), 0), h1 = Math.max(gen.surface(pts[n - 1][0], pts[n - 1][1]), 0);
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[Math.min(i + 1, n - 1)], o = pts[Math.max(i - 1, 0)];
        let tx = q[0] - o[0], tz = q[1] - o[1];
        const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const rx = -tz, rz = tx;
        if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
        const base = P.length / 3;
        for (let k = 0; k < 3; k++) {
          const lat = (k - 1);
          const x = p[0] + rx * lat * w / 2, z = p[1] + rz * lat * w / 2;
          let y;
          if (path.bridge) {
            const t = i / (n - 1);
            y = h0 + (h1 - h0) * t + 24 * Math.sin(Math.PI * t) + 0.3;
          } else {
            y = gen.surface(x, z) + 0.05;
            // small bridges where a road crosses a river
            const rv = gen.riverAt(p[0], p[1]);
            if (rv && rv.d < rv.half + 14) y = Math.max(y, rv.lv + 1.8);
          }
          if (!path.bridge && y < 0.4) y = 0.4;
          P.push(x, y, z); N.push(0, 1, 0); R.push(lat, along);
        }
        if (i < n - 1) for (let k = 0; k < 2; k++) {
          const a = base + k, b = a + 1, c = a + 3, d = c + 1;
          I.push(a, c, b, b, c, d);
        }
      }
      if (path.bridge) this._bridge(path, h0, h1, bridgeBatch, lights);
    }
    // ensure upward winding
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i], b = I[i + 1], c = I[i + 2];
      const ny = (P[c * 3 + 2] - P[a * 3 + 2]) * (P[b * 3] - P[a * 3]) - (P[c * 3] - P[a * 3]) * (P[b * 3 + 2] - P[a * 3 + 2]);
      if (ny > 0) { I[i + 1] = c; I[i + 2] = b; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('aRd', new THREE.Float32BufferAttribute(R, 2));
    g.setIndex(I);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    const grp = new THREE.Group();
    grp.name = 'roads';
    grp.add(m);
    for (const bm of bridgeBatch.meshes()) grp.add(bm);
    return grp;
  }

  _bridge(path, h0, h1, batch, lights) {
    const pts = path.pts, n = pts.length;
    const a = pts[0], b = pts[n - 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    const yaw = Math.atan2(-dz, dx); // local x along the bridge
    const yAt = (t) => h0 + (h1 - h0) * t + 24 * Math.sin(Math.PI * t);
    const segs = 40;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs, tm = (t0 + t1) / 2;
      const x = a[0] + dx * len * tm, z = a[1] + dz * len * tm;
      const y = yAt(tm);
      batch.get('concrete').walls(x, z, y - 1.6, len / segs + 0.5, path.w + 4, 1.6, yaw);
      // railings
      for (const s of [-1, 1]) batch.get('metalGrey').walls(x - dz * s * (path.w / 2 + 1.8), z + dx * s * (path.w / 2 + 1.8), y + 0.3, len / segs + 0.5, 0.15, 1.0, yaw);
      if (i % 5 === 2 && i > 3 && i < segs - 4) {
        // piers down to the sea bed
        batch.get('concrete').walls(x, z, -10, 4, 7, y - 1.6 + 10, yaw);
      }
    }
    // two pylons with stay cables
    for (const tp of [0.3, 0.7]) {
      const x = a[0] + dx * len * tp, z = a[1] + dz * len * tp, y = yAt(tp);
      for (const s of [-1, 1]) {
        const px = x - dz * s * (path.w / 2 + 3), pz = z + dx * s * (path.w / 2 + 3);
        batch.get('concrete').walls(px, pz, -10, 3, 3, y + 75, yaw);
        lights.add([px, y + 66, pz], [1, 0.05, 0.02], 0.8, 4, MODE.BLINK, 0, 0);
        for (let k = 1; k <= 8; k++) {
          for (const dir of [-1, 1]) {
            const ct = tp + dir * k * 0.022;
            const cx = a[0] + dx * len * ct - dz * s * (path.w / 2 + 3), cz = a[1] + dz * len * ct + dx * s * (path.w / 2 + 3), cy = yAt(ct);
            const top = new THREE.Vector3(px, y + 60 - k * 2.5, pz), bot = new THREE.Vector3(cx, cy + 0.5, cz);
            const mid = top.clone().add(bot).multiplyScalar(0.5), L = top.distanceTo(bot);
            const geo = new THREE.CylinderGeometry(0.08, 0.08, L, 4, 1, true);
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bot).normalize());
            batch.get('white').addGeometry(geo, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
          }
        }
      }
    }
    for (let i = 0; i <= 20; i++) {
      const t = i / 20, x = a[0] + dx * len * t, z = a[1] + dz * len * t, y = yAt(t);
      for (const s of [-1, 1]) lights.add([x - dz * s * (path.w / 2 + 1.8), y + 7, z + dx * s * (path.w / 2 + 1.8)], [1, 0.7, 0.35], 0.6, 2.5, MODE.STEADY, 0, 0);
    }
  }
}

// ------------------------------------------------------------------ towns
export function buildTowns(towns, gen, lc, roads, airports, materials, lights, quality) {
  const group = new THREE.Group();
  group.name = 'towns';
  const density = quality === 'high' ? 1 : quality === 'medium' ? 0.7 : 0.35;
  const houseWalls = ['house1', 'house2', 'house3', 'brick'];
  const houseRoofs = ['roofTile', 'roofTile', 'roofTile2', 'roofTile3'];
  let count = 0;
  for (const T of towns) {
    const batch = new MeshBatch(materials);
    const r = rng(Math.round(T.x * 7 + T.z * 13));
    const c = Math.cos(T.angle), s = Math.sin(T.angle);
    const toW = (lx, lz) => [T.x + c * lx - s * lz, T.z + s * lx + c * lz];
    const B = T.block, nB = Math.ceil(T.r / B) + 1;
    const city = T.kind === 'city';
    const okSite = (x, z, w, d, yaw) => {
      if (Math.abs(x) > HALF - 100 || Math.abs(z) > HALF - 100) return null;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      let mn = Infinity, mx = -Infinity;
      for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [0, 0]]) {
        const h = gen.surface(x + lx * cy + lz * sy, z - lx * sy + lz * cy);
        mn = Math.min(mn, h); mx = Math.max(mx, h);
      }
      if (mn < 1.8 || mx - mn > Math.max(7, w * 0.4)) return null;
      for (const L of gen.lakes) if (Math.hypot(x - L.x, z - L.z) < L.r * 1.6) return null;
      if (roads.dist(x, z) < Math.max(w, d) / 2 + 3) return null;
      if (gen.riverDist(x, z) < Math.max(w, d) / 2 + 4) return null;
      for (const a of airports) if (Math.hypot(x - a.x, z - a.z) < a._radius + 60) return null;
      return { y: mn, top: mx };
    };
    for (let bi = -nB; bi < nB; bi++) for (let bj = -nB; bj < nB; bj++) {
      const lcx = (bi + 0.5) * B, lcz = (bj + 0.5) * B;
      const dn = Math.hypot(lcx, lcz) / T.r;
      if (dn > 1.05) continue;
      const [bx, bz] = toW(lcx, lcz);
      if (lc.urban(bx, bz) < 0.35) continue;
      const hb = B / 2 - 7;
      const yaw = -T.angle; // local x of buildings along the town grid x axis
      // street-corner lights
      const [sx, sz] = toW(bi * B, bj * B);
      if (r() < 0.8 * density + 0.2) { const hh = gen.surface(sx + 4, sz + 4); if (hh > 1) lights.add([sx + 4, hh + 7, sz + 4], [1, 0.62, 0.28], 0.7, 2.2, MODE.STEADY, 0, 0); }
      const core = city ? dn < 0.28 : dn < 0.12;
      const mid = city ? dn < 0.6 : dn < 0.38;
      if (core) {
        // 1-4 large buildings
        const n = 1 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) {
          if (r() > density + 0.2) continue;
          const w = hb * (n === 1 ? 1.6 : 0.85) * (0.7 + r() * 0.3), d = hb * (n === 1 ? 1.6 : 0.85) * (0.7 + r() * 0.3);
          const ox = n === 1 ? 0 : (k % 2 ? 1 : -1) * hb * 0.48, oz = n === 1 ? 0 : (k < 2 ? -1 : 1) * hb * 0.48;
          const [x, z] = toW(lcx + ox, lcz + oz);
          const site = okSite(x, z, w, d, yaw);
          if (!site) continue;
          const tall = city ? 18 + Math.pow(r(), 2.2) * 95 * (1 - dn / 0.3) + 10 : 10 + r() * 10;
          const m = r() < 0.45 ? 'glass' : r() < 0.6 ? 'office' : 'apart';
          batch.get(m).walls(x, z, site.y, w, d, tall, yaw, r(), 0, 12, 3);
          batch.get('roofFlat').flatRoof(x, z, site.y + tall, w, d, yaw);
          if (tall > 40 && r() < 0.5) lights.add([x, site.y + tall + 3, z], [1, 0.05, 0.02], 0.8, 3, MODE.BLINK, r(), 0);
          if (r() < 0.6) { batch.get('concrete').walls(x, z, site.y + tall, w * 0.3, d * 0.3, 3, yaw); batch.get('roofFlat').flatRoof(x, z, site.y + tall + 3, w * 0.3, d * 0.3, yaw); }
          count++;
        }
      } else if (mid) {
        // perimeter apartment blocks
        for (let side = 0; side < 4; side++) {
          if (r() > 0.85 * density + 0.1) continue;
          const along = side % 2 === 0;
          const w = along ? hb * 1.6 : 12, d = along ? 12 : hb * 1.6;
          const off = (side < 2 ? -1 : 1) * (hb - 6);
          const [x, z] = toW(lcx + (along ? 0 : off), lcz + (along ? off : 0));
          const site = okSite(x, z, w, d, yaw);
          if (!site) continue;
          const fl = 3 + Math.floor(r() * (city ? 5 : 3));
          const m = r() < 0.5 ? 'apart' : r() < 0.6 ? 'brick' : 'house3';
          batch.get(m).walls(x, z, site.y, w, d, fl * 3, yaw, r(), 0, 12, 3);
          if (r() < 0.6) batch.get('roofFlat').flatRoof(x, z, site.y + fl * 3, w, d, yaw);
          else {
            const rw2 = along ? w : d, rd2 = along ? d : w, ry = along ? yaw : yaw + Math.PI / 2;
            batch.get(houseRoofs[Math.floor(r() * 4)]).gableRoof(x, z, site.y + fl * 3, rw2, rd2, 3.5, ry, 0.3);
            batch.get(m).gableEnds(x, z, site.y + fl * 3, rw2, rd2, 3.5, ry);
          }
          count++;
        }
      } else {
        // houses along the block edges
        const per = Math.max(1, Math.floor((2 * hb) / 15));
        for (let side = 0; side < 4; side++) for (let k = 0; k < per; k++) {
          if (r() > 0.86 * density) continue;
          const t = -hb + (2 * hb * (k + 0.5)) / per;
          const off = (side < 2 ? -1 : 1) * (hb - 7);
          const along = side % 2 === 0;
          const lx = lcx + (along ? t : off), lz = lcz + (along ? off : t);
          const [x, z] = toW(lx, lz);
          const w = 8 + r() * 4, d = 7 + r() * 3;
          const hy = along ? yaw : yaw + Math.PI / 2;
          const site = okSite(x, z, w, d, hy);
          if (!site) continue;
          const fl = r() < 0.6 ? 2 : 1;
          const hh = fl * 2.9 + 0.3;
          const wi = Math.floor(r() * 4);
          // on slopes the house stands on the uphill corner with a foundation down to the low side
          const y0 = site.top - 0.25, fnd = site.top - site.y + 0.6;
          batch.get(houseWalls[wi]).walls(x, z, y0, w, d, hh, hy, r(), 0, 12, fnd);
          const rh = 2.2 + r() * 1.6;
          batch.get(houseRoofs[Math.floor(r() * 4)]).gableRoof(x, z, y0 + hh, w, d, rh, hy, 0.45);
          batch.get(houseWalls[wi]).gableEnds(x, z, y0 + hh, w, d, rh, hy, 0, hh / 12);
          count++;
        }
        // occasional industrial hall at the outskirts
        if (dn > 0.7 && r() < 0.06) {
          const [x, z] = toW(lcx, lcz);
          const site = okSite(x, z, hb * 1.4, hb * 0.9, yaw);
          if (site) {
            batch.get('industrial').walls(x, z, site.y, hb * 1.4, hb * 0.9, 8, yaw, 0, 0, 12, 2);
            batch.get('roofFlat').flatRoof(x, z, site.y + 8, hb * 1.4, hb * 0.9, yaw);
          }
        }
      }
    }
    for (const m of batch.meshes()) { m.userData.town = { x: T.x, z: T.z, r: T.r }; group.add(m); }
  }
  group.userData.count = count;
  return group;
}

// ------------------------------------------------------------------ trees
function treeGeometries() {
  const col = (g, f) => {
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const v = f(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = v[0]; c[i * 3 + 1] = v[1]; c[i * 3 + 2] = v[2]; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  const merge = (list) => {
    const P = [], N = [], C = [];
    for (const g0 of list) {
      const g = g0.index ? g0.toNonIndexed() : g0;
      P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); C.push(...g.attributes.color.array);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.computeBoundingSphere();
    return g;
  };
  const sphNormals = (g, cx, cy, cz, k = 0.8) => {
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i) - cx, p.getY(i) - cy, p.getZ(i) - cz).normalize();
      const o = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i));
      o.lerp(v, k).normalize();
      n.setXYZ(i, o.x, o.y, o.z);
    }
    return g;
  };
  const trunkC = () => [0.07, 0.045, 0.03];
  const leafC = (y, top) => { const t = Math.min(1, Math.max(0, (y - 0.25) / 0.7)); return [0.028 + 0.05 * t, 0.055 + 0.07 * t, 0.018 + 0.022 * t]; };
  const needleC = (y, top) => { const t = Math.min(1, Math.max(0, y / top)); return [0.016 + 0.024 * t, 0.04 + 0.04 * t, 0.024 + 0.02 * t]; };
  // deciduous (unit height 1): short trunk, broad irregular crown of overlapping lobes reaching low down
  const trunk = col(new THREE.CylinderGeometry(0.022, 0.04, 0.42, 5).translate(0, 0.21, 0), trunkC);
  const blobs = [];
  const r = rng(5);
  const lobes = [[0, 0.74, 0, 0.25], [0.17, 0.58, 0.05, 0.22], [-0.14, 0.6, 0.12, 0.21], [-0.06, 0.57, -0.17, 0.22], [0.1, 0.44, -0.08, 0.2], [-0.12, 0.42, 0.02, 0.19], [0.05, 0.62, 0.02, 0.27]];
  for (const [x, y, z, s] of lobes) {
    const g = new THREE.IcosahedronGeometry(s, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 0.82 + r() * 0.36; p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.85 + y, p.getZ(i) * k + z); }
    g.computeVertexNormals();
    sphNormals(g, 0, 0.58, 0, 0.75);
    blobs.push(col(g, (xx, yy) => leafC(yy, 1)));
  }
  const decNear = merge([trunk, ...blobs]);
  const coneN = [];
  coneN.push(col(new THREE.CylinderGeometry(0.018, 0.03, 0.22, 5).translate(0, 0.11, 0), trunkC));
  // spruce / fir: five drooping tiers, narrow spire
  for (const [y, rr, h] of [[0.1, 0.22, 0.3], [0.26, 0.19, 0.28], [0.42, 0.155, 0.26], [0.58, 0.115, 0.24], [0.74, 0.07, 0.26]]) {
    const g = new THREE.ConeGeometry(rr, h, 8, 1, true).translate(0, y + h / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { if (p.getY(i) < y + 0.01) { const a = Math.atan2(p.getZ(i), p.getX(i)); const k = 0.85 + 0.3 * Math.abs(Math.sin(a * 2.5 + y * 9)); p.setXYZ(i, p.getX(i) * k, p.getY(i) - 0.03 * k, p.getZ(i) * k); } }
    g.computeVertexNormals();
    sphNormals(g, 0, y, 0, 0.35);
    coneN.push(col(g, (xx, yy) => needleC(yy, 1)));
  }
  const conNear = merge(coneN);
  // far versions
  const decFarG = new THREE.OctahedronGeometry(0.36, 0).scale(1, 0.95, 1).translate(0, 0.58, 0);
  sphNormals(decFarG, 0, 0.6, 0, 1);
  const decFar = merge([col(decFarG, (x, y) => leafC(y, 1))]);
  const conFarG = new THREE.ConeGeometry(0.21, 0.92, 5, 1, true).translate(0, 0.54, 0);
  const conFar = merge([col(conFarG, (x, y) => needleC(y, 1))]);
  return { decNear, conNear, decFar, conFar };
}

export class Trees {
  constructor(gen, lc, roads, airports, towns, quality, noiseTex) {
    this.gen = gen; this.lc = lc; this.roads = roads; this.airports = airports; this.towns = towns;
    this.quality = quality;
    this.tile = 768;
    this.spacing = quality === 'high' ? 8.5 : quality === 'medium' ? 11 : 16;
    this.nearR = quality === 'high' ? 900 : quality === 'medium' ? 650 : 350;
    this.farR = quality === 'high' ? 4800 : quality === 'medium' ? 3000 : 1100;
    this.farFrac = quality === 'high' ? 0.7 : 0.5;
    this.group = new THREE.Group();
    this.group.name = 'trees';
    this.geo = treeGeometries();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    extendStandard(mat, {
      uniforms: { uNoiseT: { value: noiseTex } },
      fragPars: 'uniform sampler2D uNoiseT;',
      color: 'diffuseColor.rgb *= 0.72 + 0.56 * texture(uNoiseT, vWPos.xz / 2.7 + vWPos.y / 3.1).r;',
      key: 'tree',
    });
    this.mat = mat;
    this.tiles = new Map();
    this.jobs = new Map();
    this.frame = 0;
  }

  _gen(tx, tz) { const it = this._genIter(tx, tz); let v; do v = it.next(); while (!v.done); return v.value; }

  *_genIter(tx, tz) {
    const T = this.tile, sp = this.spacing, gen = this.gen, lc = this.lc;
    const r = rng(tx * 73856093 ^ tz * 19349663);
    const dec = [], con = [];
    const x0 = tx * T, z0 = tz * T;
    const nAirports = this.airports.filter((a) => Math.hypot(a.x - (x0 + T / 2), a.z - (z0 + T / 2)) < a._radius + 800), forest = lc.forTile?.(x0, z0, T) || ((x, z) => lc.forest(x, z));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), ax = new THREE.Vector3(0, 1, 0);
    for (let gz = 0; gz < T; gz += sp) { if (gz > 0) yield 0; for (let gx = 0; gx < T; gx += sp) {
      const x = x0 + gx + (r() - 0.5) * sp * 0.9, z = z0 + gz + (r() - 0.5) * sp * 0.9;
      let f = forest(x, z);
      const u = lc.urban(x, z);
      const fm = lc.enclosed(x, z);
      let hedge = 0, sc0 = 1;
      if (fm > 0.15 && f < 0.9) {
        const F = lc.fields.field(x, z);
        if (F.wood && F.edge > 3) f = Math.max(f, fm);
        else if (F.hedge && F.edge < 2.6) { hedge = fm * 1.5; sc0 = r() < 0.55 ? 0.3 + r() * 0.18 : 0.6 + r() * 0.5; }
        else if (F.track && F.edge < 3) continue;
        if (F.farmstead && Math.hypot(x - F.siteX, z - F.siteZ) < 40) continue;
      }
      const rd = gen.riverDist(x, z);
      if (rd < 3) continue;
      let p = f * 0.95 + hedge * 0.6 + u * 0.1 + (this.lone ?? 0.004) + (rd < 28 ? 0.45 * (1 - u) : 0);
      if (r() > p) continue;
      if (!this.unbounded && (Math.abs(x) > HALF - 50 || Math.abs(z) > HALF - 50)) continue; // earth world: unbounded
      const h = gen.surface(x, z);
      if (h < 2.5 || h > (this.treeLine || 1240) + 100 * Math.sin(x / 700 + z / 900)) continue;
      let skip = false;
      for (const a of nAirports) { if (Math.hypot(x - a.x, z - a.z) < a._radius + 120) { skip = true; break; } }
      if (skip) continue;
      if (this.roads.dist(x, z) < 4) continue;
      if (h < 700 && lc.fields.laneDist(x, z) < 5.5) continue;
      let lakeSkip = false;
      for (const L of gen.lakes) if (Math.hypot(x - L.x, z - L.z) < L.r * 1.3 && h < L.level + 1) lakeSkip = true;
      if (lakeSkip) continue;
      const conifer = r() < smooth(250, 800, h + (hash2(Math.floor(x / 300), Math.floor(z / 300), 3) - 0.5) * 500) * 0.9 + 0.08;
      const s = (conifer ? 13 + r() * 13 : 9 + r() * 10) * sc0;
      q.setFromAxisAngle(ax, r() * 6.283);
      sc.set(s * (0.8 + r() * 0.4), s, s * (0.8 + r() * 0.4));
      ps.set(x - x0, h - 0.3, z - z0);
      m.compose(ps, q, sc);
      const k = 0.72 + r() * 0.5, hu = r();
      const out = conifer ? con : dec, E = m.elements; for (let i = 0; i < 16; i++) out.push(E[i]); out.push(k * (0.88 + 0.28 * hu), k, k * (1.08 - 0.25 * hu));
    } }
    yield 0;
    const mk = (arr, near, far) => {
      const n = arr.length / 19;
      if (!n) return null;
      // shuffle so a prefix is a random subset (for far LOD)
      const idx = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      const mat = new Float32Array(n * 16), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const s = idx[i] * 19, a = i * 16, b = i * 3; for (let j = 0; j < 16; j++) mat[a + j] = arr[s + j]; for (let j = 0; j < 3; j++) col[b + j] = arr[s + 16 + j]; }
      const im = new THREE.InstancedBufferAttribute(mat, 16), ic = new THREE.InstancedBufferAttribute(col, 3);
      const nm = new THREE.InstancedMesh(near, this.mat, n), fm = new THREE.InstancedMesh(far, this.mat, n);
      for (const mm of [nm, fm]) {
        mm.instanceMatrix = im; mm.instanceColor = ic;
        mm.position.set(x0, 0, z0);
        mm.updateMatrix(); mm.matrixAutoUpdate = false;
        mm.frustumCulled = true;
        mm.receiveShadow = false;
        mm.visible = false;
        mm.layers.enable(5); // far shadow cascade layer (World.sunFar)
        if (this.depthMat) mm.customDepthMaterial = this.depthMat;
        this.group.add(mm);
      }
      nm.castShadow = true;
      // far-LOD trees cast into the far shadow cascade only (the near box never reaches them)
      fm.castShadow = this.quality !== 'low';
      const sphere = new THREE.Sphere(new THREE.Vector3(T / 2, gen.finalAt(x0 + T / 2, z0 + T / 2) + 10, T / 2), T * 0.75 + 40);
      nm.geometry = near; fm.geometry = far;
      nm.boundingSphere = sphere; fm.boundingSphere = sphere.clone();
      fm.count = Math.max(1, Math.floor(n * this.farFrac));
      return { near: nm, far: fm, n };
    };
    const D = mk(dec, this.geo.decNear, this.geo.decFar); yield 0;
    return { dec: D, con: mk(con, this.geo.conNear, this.geo.conFar) };
  }

  update(cam, focus, budgetMs = 4) {
    this.frame++;
    const T = this.tile, R = this.farR;
    const t0 = performance.now();
    const cx = cam.x, cz = cam.z;
    // at speed, generation favours the tiles ahead of the motion (they are needed first) and looks ahead ~2 s
    const pv = this._prevCam || (this._prevCam = { x: cx, z: cz });
    let mvx = cx - pv.x, mvz = cz - pv.z;
    pv.x = cx; pv.z = cz;
    const mv = Math.hypot(mvx, mvz);
    if (mv > 50) { mvx = 0; mvz = 0; } // teleport
    const sm = this._mv || (this._mv = { x: 0, z: 0 });
    sm.x += (mvx - sm.x) * 0.1; sm.z += (mvz - sm.z) * 0.1;
    const spd = Math.hypot(sm.x, sm.z), fx = spd > 1e-3 ? sm.x / spd : 0, fz = spd > 1e-3 ? sm.z / spd : 0;
    const look = Math.min(spd * 120, 1500);
    budgetMs *= 1 + Math.min(1, spd / 2.5); // fast and low: spend a bit more per frame on tree tiles
    const ex = cx + fx * look, ez = cz + fz * look;
    const tx0 = Math.floor((Math.min(cx, ex) - R) / T), tx1 = Math.floor((Math.max(cx, ex) + R) / T), tz0 = Math.floor((Math.min(cz, ez) - R) / T), tz1 = Math.floor((Math.max(cz, ez) + R) / T);
    const want = [];
    // trees are only visible from low altitude anyway
    const alt = cam.y - Math.max(0, this.gen.finalAt(cx, cz));
    const farR = R * (alt > 2500 ? 0.0 : alt > 1500 ? 0.6 : 1);
    for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) {
      const dx = Math.max(tx * T - cx, 0, cx - (tx + 1) * T), dz = Math.max(tz * T - cz, 0, cz - (tz + 1) * T);
      const d = Math.hypot(dx, dz, Math.max(0, alt - 30));
      let pr = d;
      if (look > 0) {
        const ox = (tx + 0.5) * T - cx, oz = (tz + 0.5) * T - cz, ol = Math.hypot(ox, oz) || 1;
        pr = d * (1.25 - 0.55 * (ox * fx + oz * fz) / ol); // ahead first, behind last
        if (d >= farR) {
          // look-ahead ring: pre-generate (but don't show) tiles the camera is about to reach
          const ddx = Math.max(tx * T - ex, 0, ex - (tx + 1) * T), ddz = Math.max(tz * T - ez, 0, ez - (tz + 1) * T);
          const d2 = Math.hypot(ddx, ddz, Math.max(0, alt - 30));
          if (d2 < farR * 0.8) want.push({ tx, tz, d, pr: d2 + look, pre: true });
          continue;
        }
      }
      if (d < farR) want.push({ tx, tz, d, pr });
    }
    want.sort((a, b) => a.pr - b.pr);
    for (const w of want) {
      const key = w.tx * 100000 + w.tz;
      let t = this.tiles.get(key);
      if (!t) {
        // tiles are generated incrementally (row by row) within the frame budget
        if (performance.now() - t0 > budgetMs) continue;
        let job = this.jobs.get(key);
        if (!job) { job = this._genIter(w.tx, w.tz); this.jobs.set(key, job); }
        let v;
        do v = job.next(); while (!v.done && performance.now() - t0 < budgetMs);
        if (!v.done) continue;
        this.jobs.delete(key);
        t = v.value;
        this.tiles.set(key, t);
      }
      t.used = this.frame;
      if (w.pre) { for (const g of [t.dec, t.con]) if (g) { g.near.visible = false; g.far.visible = false; } continue; }
      const near = w.d < this.nearR;
      const thin = w.d > R * 0.7 ? 0.5 : 1; // outer ring: half the far-LOD instances
      // the near shadow box hugs the aircraft: from ~300 m up no tree reaches it (saves the whole tree shadow pass)
      const shN = alt < 300 && (w.d < 700 || this.quality === 'high'), shF = this.quality !== 'low' && alt < (this.quality === 'high' ? 1500 : 300);
      for (const g of [t.dec, t.con]) if (g) { g.near.castShadow = shN; g.far.castShadow = shF; g.near.visible = near; g.far.visible = !near; g.far.count = Math.max(1, Math.floor(g.n * this.farFrac * thin)); }
    }
    for (const [key, t] of this.tiles) {
      if (t.used === this.frame) continue;
      for (const g of [t.dec, t.con]) if (g) { g.near.visible = false; g.far.visible = false; }
      if (this.frame - t.used > 300) {
        for (const g of [t.dec, t.con]) if (g) { this.group.remove(g.near); this.group.remove(g.far); g.near.dispose(); }
        this.tiles.delete(key);
      }
    }
  }
}

// ------------------------------------------------------------------ landmarks
export function buildLandmarks(gen, materials, lights, airports) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const batch = new MeshBatch(materials);
  const findLand = (x, z, coastal) => {
    let best = null;
    for (let rr = 0; rr <= 2500; rr += 50) {
      for (let a = 0; a < 16; a++) {
        const px = x + Math.cos(a / 16 * 6.283) * rr, pz = z + Math.sin(a / 16 * 6.283) * rr;
        const h = gen.surface(px, pz);
        if (h > 4 && (!coastal || h < 40)) { best = [px, pz, h]; break; }
      }
      if (best) break;
    }
    return best || [x, z, Math.max(gen.surface(x, z), 0)];
  };
  // lighthouses
  const beams = [];
  for (const [x0, z0] of LANDMARKS.lighthouses) {
    const [x, z, h] = findLand(x0, z0, true);
    const H = 26;
    for (let k = 0; k < 6; k++) {
      const r0 = 3 - k * 0.25, r1 = 3 - (k + 1) * 0.25;
      batch.get(k % 2 ? 'red' : 'white').addGeometry(new THREE.CylinderGeometry(r1, r0, H / 6, 14, 1, true), new THREE.Matrix4().makeTranslation(x, h + (k + 0.5) * H / 6, z));
    }
    batch.get('white').walls(x + 4, z, h - 1, 6, 5, 4, 0);
    batch.get('roofTile3').gableRoof(x + 4, z, h + 3, 6, 5, 1.6, 0);
    batch.get('dark').addGeometry(new THREE.CylinderGeometry(2.2, 2.2, 0.5, 12), new THREE.Matrix4().makeTranslation(x, h + H + 0.2, z));
    batch.get('towerGlass').addGeometry(new THREE.CylinderGeometry(1.4, 1.4, 2.4, 10, 1, true), new THREE.Matrix4().makeTranslation(x, h + H + 1.6, z));
    batch.get('red').addGeometry(new THREE.ConeGeometry(1.7, 1.6, 10), new THREE.Matrix4().makeTranslation(x, h + H + 3.6, z));
    lights.add([x, h + H + 1.6, z], [1, 0.95, 0.8], 2.5, 30, MODE.BEACON, 0, 0, [1, 0.95, 0.8]);
    beams.push([x, h + H + 1.6, z]);
  }
  // radio mast on a hill
  {
    const [x, z, h] = findLand(LANDMARKS.mast[0], LANDMARKS.mast[1], false);
    const H = 240, seg = 12;
    for (let k = 0; k < seg; k++) {
      batch.get(k % 2 ? 'red' : 'white').walls(x, z, h + k * H / seg, 2.2 - k * 0.1, 2.2 - k * 0.1, H / seg, 0.3);
    }
    for (let k = 1; k <= 4; k++) lights.add([x, h + (H * k) / 4 + 1, z], [1, 0.03, 0.01], 1.4, 8, MODE.BLINK, 0.1 * k, 0);
    // guy wires
    for (let a = 0; a < 3; a++) for (const fr of [0.4, 0.8]) {
      const ang = a / 3 * 6.283 + 0.3;
      const gx = x + Math.cos(ang) * H * 0.45, gz = z + Math.sin(ang) * H * 0.45;
      const top = new THREE.Vector3(x, h + H * fr, z), bot = new THREE.Vector3(gx, gen.surface(gx, gz), gz);
      const mid = top.clone().add(bot).multiplyScalar(0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bot).normalize());
      batch.get('metalGrey').addGeometry(new THREE.CylinderGeometry(0.05, 0.05, top.distanceTo(bot), 3, 1, true), new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    }
    batch.get('concrete').walls(x + 12, z + 6, h - 1, 10, 6, 4, 0.3);
    batch.get('roofFlat').flatRoof(x + 12, z + 6, h + 3, 10, 6, 0.3);
  }
  // wind farm
  const turbines = [];
  const bladeGeo = new THREE.BoxGeometry(1.0, 38, 0.35).translate(0, 19, 0);
  {
    const p = bladeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); const k = 1 - (y / 38) * 0.75; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    bladeGeo.computeVertexNormals();
  }
  const turbMat = materials.white;
  // one draw per turbine: the nacelle goes into the static batch, hub + blades are one rotor mesh
  const rotorGeo = mergeGeometries([new THREE.SphereGeometry(1.4, 10, 8), ...[0, 1, 2].map((b) => bladeGeo.clone().rotateZ(b * 2.094))]);
  for (const [x0, z0] of LANDMARKS.windfarm) {
    const [x, z, h] = findLand(x0, z0, false);
    const H = 85;
    batch.get('white').addGeometry(new THREE.CylinderGeometry(1.4, 2.4, H, 12, 1, true), new THREE.Matrix4().makeTranslation(x, h + H / 2, z));
    const yaw = 1.2; // facing the prevailing westerly wind
    const head = new THREE.Group();
    head.position.set(x, h + H, z);
    head.rotation.y = yaw;
    head.updateMatrix();
    batch.get('white').addGeometry(new THREE.BoxGeometry(3, 3.2, 9).translate(0, 0, 1.5), head.matrix.clone());
    const rotor = new THREE.Mesh(rotorGeo, turbMat);
    rotor.castShadow = true;
    rotor.position.set(0, 0, -3.4);
    head.add(rotor);
    group.add(head);
    turbines.push({ rotor, phase: Math.random() * 6 });
    lights.add([x, h + H + 2.2, z], [1, 0.03, 0.01], 1.0, 5, MODE.BLINK, 0, 0);
  }
  // harbour piers and boats in Tenby bay
  {
    const [hx, hz] = LANDMARKS.harbor;
    const r = rng(77);
    for (let k = 0; k < 4; k++) {
      const x = hx - 300 + k * 200, z = hz;
      batch.get('concrete').walls(x, z + 150, -3, 12, 300, 4.2, 0);
      for (let b = 0; b < 5; b++) {
        if (r() < 0.3) continue;
        const bx = x + (r() < 0.5 ? -14 : 14), bz = z + 30 + b * 50;
        const L = 10 + r() * 14;
        batch.get(r() < 0.5 ? 'white' : 'red').walls(bx, bz, -0.6, 4, L, 2.2, 0);
        batch.get('white').walls(bx, bz + L * 0.1, 1.6, 3, L * 0.35, 2, 0);
        lights.add([bx, 5, bz], [1, 0.8, 0.5], 0.4, 1.2, MODE.STEADY, 0, 0);
      }
      for (let l = 0; l < 6; l++) lights.add([x, 6, z + l * 55], [1, 0.62, 0.3], 0.7, 2.2, MODE.STEADY, 0, 0);
    }
  }
  for (const m of batch.meshes()) group.add(m);
  // rotating light beams of the lighthouses (visible at night)
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uNight: { value: 0 } },
    vertexShader: `varying float vA;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main(){ vA = 1.0 - position.z / 600.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform float uNight; varying float vA;
      #include <logdepthbuf_pars_fragment>
      void main(){
      #include <logdepthbuf_fragment>
      gl_FragColor = vec4(vec3(1.0, 0.95, 0.8) * 0.05 * vA * vA * uNight, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beamGeo = new THREE.ConeGeometry(28, 600, 16, 1, true).translate(0, -300, 0).rotateX(-Math.PI / 2);
  const beamObjs = beams.map(([x, y, z]) => {
    const b = new THREE.Group();
    b.position.set(x, y, z);
    for (const s of [0, Math.PI]) { const m = new THREE.Mesh(beamGeo, beamMat); m.rotation.y = s; b.add(m); }
    group.add(b);
    return b;
  });
  group.userData.update = (time, night) => {
    for (const t of turbines) t.rotor.rotation.z = time * 1.6 + t.phase;
    beamMat.uniforms.uNight.value = night;
    for (const b of beamObjs) { b.visible = night > 0.05; b.rotation.y = Math.PI / 2 - time * 6.2831853 * 0.33; }
  };
  return group;
}

// ------------------------------------------------------------------ farmsteads
// A farmhouse, barn and shed at the site of the farmstead parcels (same hash as the shader's yards),
// merged per material for the whole world (few draw calls); a yard lamp each for the night.
export function buildFarmsteads(gen, lc, roads, airports, towns, materials, lights, quality) {
  const group = new THREE.Group();
  group.name = 'farmsteads';
  if (quality === 'low') return group;
  const batch = new MeshBatch(materials);
  const N = Math.ceil(HALF / FIELD_CELL), o = [0, 0];
  const walls = ['house1', 'house2', 'house3', 'brick'], roofs = ['roofTile', 'roofTile2', 'roofTile3', 'roofTile'];
  let count = 0;
  for (let cy = -N; cy < N; cy++) for (let cx = -N; cx < N; cx++) {
    const ch = hash12(cx + 0.37, cy + 0.37);
    if (ch < FARM_T0 || ch >= FARM_T1) continue;
    hash22(cx, cy, o);
    const qx = (cx + o[0] * 0.84 + 0.08) * FIELD_CELL, qz = (cy + o[1] * 0.84 + 0.08) * FIELD_CELL;
    const w = lc.fields.warp(qx, qz, 1700, 55);
    const x = qx - w[0], z = qz - w[1];
    if (Math.abs(x) > HALF - 200 || Math.abs(z) > HALF - 200) continue;
    if (lc.farm(x, z) < 0.45) continue;
    if (gen.riverDist(x, z) < 40) continue;
    if (roads.dist(x, z) < 20) continue;
    let bad = false;
    for (const a of airports) if (Math.hypot(x - a.x, z - a.z) < a._radius + 250) { bad = true; break; }
    for (const t of towns) if (Math.hypot(x - t.x, z - t.z) < t.r * 1.1) { bad = true; break; }
    if (bad) continue;
    const r = rng(cx * 7919 + cy * 104729);
    const yaw = hash12(cx + 3.1, cy + 3.1) * Math.PI; // parcel working direction
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const place = (lx, lz, bw, bd) => {
      const px = x + lx * cyw + lz * syw, pz = z - lx * syw + lz * cyw;
      let mn = Infinity, mx = -Infinity;
      for (const [ax, az] of [[-bw / 2, -bd / 2], [bw / 2, -bd / 2], [bw / 2, bd / 2], [-bw / 2, bd / 2]]) {
        const h = gen.surface(px + ax * cyw + az * syw, pz - ax * syw + az * cyw);
        mn = Math.min(mn, h); mx = Math.max(mx, h);
      }
      if (mn < 2 || mx - mn > 5) return null;
      return { px, pz, y: mn - 0.3, top: mx };
    };
    // farmhouse
    const hw = 9 + r() * 4, hd = 7 + r() * 2;
    const H = place(-6, -8, hw, hd);
    if (!H) continue;
    const wi = Math.floor(r() * 4), hh = 5.8 + (H.top - H.y);
    batch.get(walls[wi]).walls(H.px, H.pz, H.y, hw, hd, hh, yaw, r(), 0, 12, 2);
    const rh = 2.6 + r() * 1.2;
    batch.get(roofs[Math.floor(r() * 4)]).gableRoof(H.px, H.pz, H.y + hh, hw, hd, rh, yaw, 0.45);
    batch.get(walls[wi]).gableEnds(H.px, H.pz, H.y + hh, hw, hd, rh, yaw, 0, hh / 12);
    // barn (long, metal or tiled roof)
    const bw = 22 + r() * 16, bd = 11 + r() * 5;
    const B = place(10, 6, bw, bd);
    if (B) {
      const bh = 5 + r() * 2 + (B.top - B.y);
      batch.get(r() < 0.5 ? 'industrial' : 'brick').walls(B.px, B.pz, B.y, bw, bd, bh, yaw, r(), 0, 12, 1);
      batch.get(r() < 0.55 ? 'hangar' : 'roofTile2').gableRoof(B.px, B.pz, B.y + bh, bw, bd, 3 + r() * 1.5, yaw, 0.4);
      batch.get('industrial').gableEnds(B.px, B.pz, B.y + bh, bw, bd, 3, yaw);
    }
    if (r() < 0.6) {
      const S = place(-14, 12, 10, 7);
      if (S) { batch.get('concrete').walls(S.px, S.pz, S.y, 10, 7, 3.6 + S.top - S.y, yaw); batch.get('hangar').flatRoof(S.px, S.pz, S.y + 3.6 + S.top - S.y, 10.5, 7.5, yaw); }
    }
    // grain silos
    if (r() < 0.3 && B) for (let k = 0; k < 2; k++) {
      const sx = B.px + (bw / 2 + 5) * cyw, sz = B.pz - (bw / 2 + 5) * syw + k * 7;
      const g = new THREE.CylinderGeometry(3, 3, 12, 10, 1);
      batch.get('metalGrey').addGeometry(g, new THREE.Matrix4().makeTranslation(sx, B.y + 6, sz));
    }
    if (r() < 0.75) lights.add([H.px + 6 * cyw, H.y + 4.5, H.pz - 6 * syw], [1, 0.72, 0.4], 0.55, 1.8, MODE.STEADY, 0, 0);
    count++;
  }
  for (const m of batch.meshes()) { m.receiveShadow = true; group.add(m); }
  group.userData.count = count;
  return group;
}

// street lights along the main roads near towns and at junction villages
export function addRoadLights(roads, towns, gen, lights) {
  for (const p of roads.paths) {
    if (p.bridge) continue;
    let acc = 0;
    for (let i = 1; i < p.pts.length; i++) {
      const a = p.pts[i - 1], b = p.pts[i];
      acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc < 42) continue;
      acc = 0;
      let near = false;
      for (const t of towns) if (Math.hypot(b[0] - t.x, b[1] - t.z) < t.r * 1.7) { near = true; break; }
      if (!near) continue;
      const tx = b[0] - a[0], tz = b[1] - a[1], tl = Math.hypot(tx, tz) || 1, side = (i % 2 ? 1 : -1) * (p.w / 2 + 1.5);
      const x = b[0] - (tz / tl) * side, z = b[1] + (tx / tl) * side, h = gen.surface(x, z);
      if (h > 1) lights.add([x, h + 8, z], [1, 0.66, 0.32], 0.7, 2.2, MODE.STEADY, 0, 0);
    }
  }
}
