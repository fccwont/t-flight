// Procedural downhill course: a winding centerline with kickers and drops, a heightfield mountain
// carved around it, and merged scenery (trees, rocks, course flags).
(function () {
  const DH = (window.DH = window.DH || {});
  const { geometry, mat4 } = TE;

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  DH.buildTrack = function (seed = 7) {
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const range = (a, b) => a + rand() * (b - a);

    const LENGTH = 1800, DS = 2, HALF_WIDTH = 6;
    const FINISH_S = LENGTH - 90;
    const ph = [range(0, 6.28), range(0, 6.28), range(0, 6.28)];

    // ---------- Jumps ----------
    const features = [];
    for (let s = 140; s < FINISH_S - 80; s += range(70, 130)) {
      if (rand() < 0.65) features.push({ type: 'kicker', s, h: range(1.4, 2.4), len: range(9, 12) });
      else features.push({ type: 'drop', s, h: range(3, 5.5) });
    }
    // Returns [offset on the riding line, offset for the banks beside it].
    const featureOffset = (s) => {
      let full = 0, bank = 0;
      for (const f of features) {
        if (f.type === 'kicker') {
          if (s > f.s - f.len && s <= f.s) {
            const u = (s - (f.s - f.len)) / f.len;
            full += f.h * u * u; // curved ramp that launches you
          }
          const land = -f.h * 1.3 * smooth(f.s, f.s + 22, s); // steeper landing slope
          full += land;
          bank += land;
        } else {
          const d = -f.h * smooth(f.s, f.s + 3, s);
          full += d;
          bank += d;
        }
      }
      return [full, bank];
    };

    // ---------- Centerline ----------
    // z strictly decreases along the track, which makes nearest-point lookups cheap.
    const samples = [];
    let x = 0, z = 0, y = 450;
    for (let i = 0; i * DS <= LENGTH; i++) {
      const s = i * DS;
      const curvy = smooth(40, 130, s) * (1 - smooth(FINISH_S - 70, FINISH_S - 10, s));
      const theta = clamp(
        curvy * (0.75 * Math.sin(s / 110 + ph[0]) + 0.45 * Math.sin(s / 47 + ph[1]) + 0.2 * Math.sin(s / 23 + ph[2])),
        -1.3, 1.3
      );
      const grade =
        smooth(20, 60, s) * (1 - 0.8 * smooth(FINISH_S, FINISH_S + 30, s)) *
        (0.17 + 0.07 * Math.sin(s / 170 + ph[2]) + 0.04 * Math.sin(s / 60 + ph[0]));
      if (i > 0) {
        x += Math.sin(theta) * DS;
        z -= Math.cos(theta) * DS;
        y -= grade * DS;
      }
      samples.push({ s, x, z, baseY: y, dirX: Math.sin(theta), dirZ: -Math.cos(theta) });
    }
    for (const p of samples) {
      const [full, bank] = featureOffset(p.s);
      p.y = p.baseY + full;
      p.bankY = p.baseY + bank;
    }
    const last = samples.length - 1;

    function nearestIndex(px, pz) {
      let lo = 0, hi = last;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (samples[mid].z > pz) lo = mid + 1;
        else hi = mid;
      }
      let best = lo, bestD = Infinity;
      for (let k = lo; k <= last; k++) {
        const p = samples[k], dz = p.z - pz;
        if (dz * dz > bestD) break;
        const d = (p.x - px) ** 2 + dz * dz;
        if (d < bestD) (bestD = d), (best = k);
      }
      for (let k = lo - 1; k >= 0; k--) {
        const p = samples[k], dz = p.z - pz;
        if (dz * dz > bestD) break;
        const d = (p.x - px) ** 2 + dz * dz;
        if (d < bestD) (bestD = d), (best = k);
      }
      return best;
    }

    // Where is (x, z) relative to the track? s = distance along, lateral = signed offset (+ = right).
    function locate(px, pz) {
      const k = nearestIndex(px, pz);
      const p = samples[k];
      const dx = px - p.x, dz = pz - p.z;
      const along = dx * p.dirX + dz * p.dirZ;
      const lateral = dx * -p.dirZ + dz * p.dirX;
      const dist = Math.abs(along) <= DS ? Math.abs(lateral) : Math.hypot(dx, dz);
      return { k, s: clamp(p.s + along, 0, LENGTH), lateral, dist };
    }

    function profileAt(s) {
      const f = clamp(s / DS, 0, last - 1e-6);
      const k = Math.floor(f), t = f - k;
      const a = samples[k], b = samples[k + 1];
      return { y: lerp(a.y, b.y, t), bankY: lerp(a.bankY, b.bankY, t) };
    }

    function pointAt(s, lateral = 0) {
      const f = clamp(s / DS, 0, last - 1e-6);
      const k = Math.floor(f), t = f - k;
      const a = samples[k], b = samples[k + 1];
      const px = lerp(a.x, b.x, t), pz = lerp(a.z, b.z, t);
      return [px - a.dirZ * lateral, pz + a.dirX * lateral];
    }

    function dirAt(s) {
      const p = samples[clamp(Math.round(s / DS), 0, last)];
      return [p.dirX, p.dirZ];
    }

    // ---------- Terrain heightfield ----------
    const noise = (px, pz) =>
      Math.sin(px * 0.045 + Math.sin(pz * 0.03) * 2) * Math.cos(pz * 0.05 + ph[0]) * 0.6 +
      Math.sin(px * 0.13 + pz * 0.09 + ph[1]) * 0.3 +
      Math.sin(px * 0.31 - pz * 0.27) * 0.1;

    const MARGIN = 110, CELL = 2.5;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of samples) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    minX -= MARGIN; maxX += MARGIN; minZ -= MARGIN; maxZ += MARGIN;
    const cols = Math.ceil((maxX - minX) / CELL) + 1;
    const rows = Math.ceil((maxZ - minZ) / CELL) + 1;
    const count = cols * rows;
    const heights = new Float32Array(count);
    const trackMask = new Float32Array(count);
    const bankRise = new Float32Array(count);

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const px = minX + i * CELL, pz = minZ + j * CELL;
        const loc = locate(px, pz);
        const prof = profileAt(loc.s);
        const e = loc.dist - HALF_WIDTH; // meters beyond the track edge
        let h = lerp(prof.y, prof.bankY, smooth(0, 3, e));
        let rise = 0;
        if (e > 0) rise = 0.25 * e + 0.006 * e * e + noise(px, pz) * 6 * smooth(0, 40, e);
        const idx = j * cols + i;
        heights[idx] = h + rise;
        bankRise[idx] = rise;
        trackMask[idx] = 1 - smooth(-1, 1.5, e);
      }
    }

    const H = (i, j) => heights[clamp(j, 0, rows - 1) * cols + clamp(i, 0, cols - 1)];

    // Matches the mesh triangulation exactly, so riders sit right on the visible surface.
    function heightAt(px, pz) {
      const fx = clamp((px - minX) / CELL, 0, cols - 1.001);
      const fz = clamp((pz - minZ) / CELL, 0, rows - 1.001);
      const i = Math.floor(fx), j = Math.floor(fz);
      const u = fx - i, v = fz - j;
      const h00 = H(i, j), h10 = H(i + 1, j), h01 = H(i, j + 1), h11 = H(i + 1, j + 1);
      return u >= v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h11 - h01) * u + (h01 - h00) * v;
    }

    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const DIRT = [0.56, 0.41, 0.27], GRASS = [0.3, 0.47, 0.2], ROCK = [0.46, 0.44, 0.41], SNOW = [0.93, 0.95, 1];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const idx = j * cols + i, px = minX + i * CELL, pz = minZ + j * CELL;
        positions.set([px, heights[idx], pz], idx * 3);
        const n = TE.vec3.normalize([H(i - 1, j) - H(i + 1, j), 2 * CELL, H(i, j - 1) - H(i, j + 1)]);
        normals.set(n, idx * 3);
        const vary = 0.9 + 0.1 * Math.sin(px * 0.7 + Math.sin(pz * 0.5) * 3);
        let c = mix3(GRASS, DIRT, trackMask[idx]);
        c = mix3(c, ROCK, smooth(0.82, 0.62, n[1]) * (1 - trackMask[idx]));
        c = mix3(c, SNOW, smooth(28, 45, bankRise[idx] + noise(pz, px) * 5));
        colors.set([c[0] * vary, c[1] * vary, c[2] * vary], idx * 3);
      }
    }
    const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
    let w = 0;
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const v = j * cols + i;
        indices[w++] = v; indices[w++] = v + cols + 1; indices[w++] = v + 1;
        indices[w++] = v; indices[w++] = v + cols; indices[w++] = v + cols + 1;
      }
    }
    const terrain = { positions, normals, colors, indices };

    // ---------- Scenery + obstacles ----------
    const OBSTACLE_CELL = 8;
    const obstacleGrid = new Map();
    const addObstacle = (ox, oz, r, top) => {
      const key = Math.floor(ox / OBSTACLE_CELL) + ',' + Math.floor(oz / OBSTACLE_CELL);
      if (!obstacleGrid.has(key)) obstacleGrid.set(key, []);
      obstacleGrid.get(key).push({ x: ox, z: oz, r, top });
    };
    function obstaclesNear(px, pz) {
      const cx = Math.floor(px / OBSTACLE_CELL), cz = Math.floor(pz / OBSTACLE_CELL);
      const out = [];
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++) {
          const list = obstacleGrid.get(cx + a + ',' + (cz + b));
          if (list) out.push(...list);
        }
      return out;
    }

    const parts = [];
    const trunkGeo = geometry.cylinder(0.18, 1.6, 5);
    const coneGeo = geometry.cone(1.3, 2.6, 6);
    const smallConeGeo = geometry.cone(0.95, 2.0, 6);
    const rockGeo = geometry.sphere(0.5, 4, 6);
    const poleGeo = geometry.cylinder(0.03, 1.3, 4);
    const boxGeo = geometry.box();

    const TRUNK = [0.4, 0.28, 0.18];
    for (let gz = minZ; gz < maxZ; gz += 7) {
      for (let gx = minX; gx < maxX; gx += 7) {
        const tx = gx + range(0, 7), tz = gz + range(0, 7);
        const loc = locate(tx, tz);
        const e = loc.dist - HALF_WIDTH;
        if (e < 2.5 || e > 80 || rand() > 0.7 - e * 0.004) continue;
        if ((loc.s < 50 || loc.s > FINISH_S - 20) && e < 14) continue; // keep start/finish open
        const th = heightAt(tx, tz), sc = range(0.8, 1.6), yaw = range(0, 6.28);
        const green = mix3([0.13, 0.33, 0.16], [0.24, 0.42, 0.18], rand());
        const at = (dy) => mat4.fromTRS([tx, th + dy * sc, tz], [0, yaw, 0], [sc, sc, sc]);
        parts.push({ geo: trunkGeo, matrix: at(0.8), color: TRUNK });
        parts.push({ geo: coneGeo, matrix: at(2.6), color: green });
        parts.push({ geo: smallConeGeo, matrix: at(3.7), color: green });
        addObstacle(tx, tz, 0.3 * sc, th + 5 * sc);
      }
    }

    // Boulders along the edges of the course.
    for (let s = 80; s < FINISH_S - 30; s += range(25, 50)) {
      const side = rand() < 0.5 ? -1 : 1;
      const lat = side * (HALF_WIDTH + range(-0.5, 2));
      const [rx, rz] = pointAt(s, lat);
      const r = range(0.5, 1.0), rh = heightAt(rx, rz);
      parts.push({
        geo: rockGeo,
        matrix: mat4.fromTRS([rx, rh + 0.2 * r, rz], [range(0, 3), range(0, 3), 0], [2 * r, 1.4 * r, 2 * r]),
        color: [0.5, 0.49, 0.47],
      });
      addObstacle(rx, rz, r * 0.9, rh + 0.8 * r);
    }

    // Course marker flags.
    for (let s = 20; s < FINISH_S; s += 12) {
      for (const side of [-1, 1]) {
        const [fx, fz] = pointAt(s, side * (HALF_WIDTH + 1));
        const fh = heightAt(fx, fz);
        const yaw = Math.atan2(-samples[Math.round(s / DS)].dirX, -samples[Math.round(s / DS)].dirZ);
        parts.push({ geo: poleGeo, matrix: mat4.fromTRS([fx, fh + 0.65, fz], [0, 0, 0], [1, 1, 1]), color: [0.9, 0.9, 0.9] });
        parts.push({
          geo: boxGeo,
          matrix: mat4.fromTRS([fx, fh + 1.15, fz], [0, yaw, 0], [0.03, 0.25, 0.4]),
          color: (s / 12) % 2 < 1 ? [1, 0.45, 0.1] : [1, 0.9, 0.2],
        });
      }
    }

    // Start and finish gates: two posts plus a banner entity for each.
    const gates = [];
    for (const [gs, color, checker] of [[34, [0.85, 0.15, 0.15], 0], [FINISH_S, [1, 1, 1], 1.2]]) {
      const p = samples[Math.round(gs / DS)];
      const yaw = Math.atan2(-p.dirX, -p.dirZ);
      let top = -Infinity;
      for (const side of [-1, 1]) {
        const [px, pz] = pointAt(gs, side * (HALF_WIDTH + 1.2));
        const ph2 = heightAt(px, pz);
        top = Math.max(top, ph2 + 5);
        parts.push({ geo: boxGeo, matrix: mat4.fromTRS([px, ph2 + 2.5, pz], [0, yaw, 0], [0.35, 5, 0.35]), color: [0.2, 0.2, 0.22] });
        addObstacle(px, pz, 0.35, ph2 + 5);
      }
      gates.push({ position: [p.x, top - 0.6, p.z], rotation: [0, yaw, 0], scale: [2 * HALF_WIDTH + 3, 1.2, 0.25], color, checker });
    }

    const scenery = geometry.merge(parts);

    return {
      samples, halfWidth: HALF_WIDTH, length: LENGTH, finishS: FINISH_S,
      locate, pointAt, dirAt, heightAt, obstaclesNear,
      terrain, scenery, gates,
    };
  };
})();
