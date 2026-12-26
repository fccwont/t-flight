// Bakes per-vertex ambient occlusion for the Learjet cockpit (run inside flight.html?aircraft=lj35 via
// tools/cdpmulti.js; prints the result as AOJSON chunks that tools/lj35_aobake_run.sh stitches into
// sim/aircraft/jet/lj35_ao.json). Own BVH + closest-hit ray casting, cosine-weighted hemisphere, 0.45 m reach.
(async () => {
  const T = sim.THREE, model = sim.ac.model; model.updateMatrixWorld(true);
  const inv = new T.Matrix4().copy(model.matrixWorld).invert();
  const BOX = new T.Box3(new T.Vector3(-11.3, 1.2, -1.0), new T.Vector3(-3.6, 3.5, 1.0)); // cockpit + passenger cabin
  const glassy = (m) => !m || m.transparent || /Glass|Light/.test(m.name || '');
  const meshes = [];
  model.traverse((o) => { if (o.isMesh && !o.userData.lj35Hidden) meshes.push(o); });
  // ---------- occluder triangles in model space
  const tris = [];
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), tb = new T.Box3();
  for (const o of meshes) {
    const mats = [].concat(o.material);
    if (mats.every(glassy)) continue;
    const g = o.geometry, pos = g.attributes.position, idx = g.index ? g.index.array : null;
    const mw = new T.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const insts = o.isInstancedMesh ? o.count : 1;
    for (let k = 0; k < insts; k++) {
      const M = mw.clone(); if (o.isInstancedMesh) { const im = new T.Matrix4(); o.getMatrixAt(k, im); M.multiply(im); }
      const n = idx ? idx.length : pos.count;
      for (let t = 0; t < n; t += 3) {
        const i0 = idx ? idx[t] : t, i1 = idx ? idx[t + 1] : t + 1, i2 = idx ? idx[t + 2] : t + 2;
        if (g.groups.length && mats.length > 1) { const gr = g.groups.find((q) => t >= q.start && t < q.start + q.count); if (gr && glassy(mats[gr.materialIndex])) continue; }
        a.fromBufferAttribute(pos, i0).applyMatrix4(M); b.fromBufferAttribute(pos, i1).applyMatrix4(M); c.fromBufferAttribute(pos, i2).applyMatrix4(M);
        tb.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
        if (!tb.intersectsBox(BOX)) continue;
        tris.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      }
    }
  }
  const TR = new Float32Array(tris), NT = TR.length / 9;
  console.log('occluder tris', NT);
  // ---------- BVH (median split, leaves ≤ 4)
  const cen = new Float32Array(NT * 3), order = new Uint32Array(NT);
  for (let i = 0; i < NT; i++) { order[i] = i; for (let k = 0; k < 3; k++) cen[i * 3 + k] = (TR[i * 9 + k] + TR[i * 9 + 3 + k] + TR[i * 9 + 6 + k]) / 3; }
  const nodes = []; // [minx,miny,minz,maxx,maxy,maxz,left/start,right/count,isLeaf]
  function build(s, e) {
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = s; i < e; i++) { const t = order[i] * 9; for (let v = 0; v < 9; v += 3) for (let k = 0; k < 3; k++) { const q = TR[t + v + k]; if (q < mn[k]) mn[k] = q; if (q > mx[k]) mx[k] = q; } }
    const id = nodes.length; nodes.push(null);
    if (e - s <= 4) { nodes[id] = [...mn, ...mx, s, e - s, 1]; return id; }
    const ax = (mx[0] - mn[0] > mx[1] - mn[1]) ? (mx[0] - mn[0] > mx[2] - mn[2] ? 0 : 2) : (mx[1] - mn[1] > mx[2] - mn[2] ? 1 : 2);
    const sub = Array.from(order.subarray(s, e)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]);
    order.set(sub, s);
    const m = (s + e) >> 1, l = build(s, m), r = build(m, e);
    nodes[id] = [...mn, ...mx, l, r, 0];
    return id;
  }
  build(0, NT);
  const NB = new Float32Array(nodes.length * 6), NI = new Int32Array(nodes.length * 3);
  nodes.forEach((n, i) => { for (let k = 0; k < 6; k++) NB[i * 6 + k] = n[k]; NI[i * 3] = n[6]; NI[i * 3 + 1] = n[7]; NI[i * 3 + 2] = n[8]; });
  console.log('bvh nodes', nodes.length);
  const stack = new Int32Array(128);
  function cast(ox, oy, oz, dx, dy, dz, tmax) {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let best = tmax, sp = 0; stack[sp++] = 0;
    while (sp) {
      const n = stack[--sp], o6 = n * 6;
      let t1 = (NB[o6] - ox) * ix, t2 = (NB[o6 + 3] - ox) * ix; let tmin = Math.min(t1, t2), tm = Math.max(t1, t2);
      t1 = (NB[o6 + 1] - oy) * iy; t2 = (NB[o6 + 4] - oy) * iy; tmin = Math.max(tmin, Math.min(t1, t2)); tm = Math.min(tm, Math.max(t1, t2));
      t1 = (NB[o6 + 2] - oz) * iz; t2 = (NB[o6 + 5] - oz) * iz; tmin = Math.max(tmin, Math.min(t1, t2)); tm = Math.min(tm, Math.max(t1, t2));
      if (tm < Math.max(tmin, 0) || tmin > best) continue;
      if (NI[n * 3 + 2]) {
        const s = NI[n * 3], cnt = NI[n * 3 + 1];
        for (let i = s; i < s + cnt; i++) {
          const t = order[i] * 9;
          const e1x = TR[t + 3] - TR[t], e1y = TR[t + 4] - TR[t + 1], e1z = TR[t + 5] - TR[t + 2];
          const e2x = TR[t + 6] - TR[t], e2y = TR[t + 7] - TR[t + 1], e2z = TR[t + 8] - TR[t + 2];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) continue;
          const id = 1 / det, sx = ox - TR[t], sy = oy - TR[t + 1], sz = oz - TR[t + 2];
          const u = (sx * px + sy * py + sz * pz) * id; if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * id; if (v < 0 || u + v > 1) continue;
          const tt = (e2x * qx + e2y * qy + e2z * qz) * id;
          if (tt > 1e-4 && tt < best) best = tt;
        }
      } else { stack[sp++] = NI[n * 3]; stack[sp++] = NI[n * 3 + 1]; }
    }
    return best;
  }
  // ---------- receivers
  const RAYS = 40, R = 0.45, dirs = [];
  for (let i = 0; i < RAYS; i++) { // cosine-weighted, Fibonacci spiral
    const u = (i + 0.5) / RAYS, phi = i * 2.399963, r = Math.sqrt(u);
    dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)]);
  }
  const out = {}; let nv = 0;
  const p = new T.Vector3(), nn = new T.Vector3(), tx = new T.Vector3(), ty = new T.Vector3();
  const t0 = performance.now();
  for (const o of meshes) {
    if (o.isInstancedMesh || !o.name) continue;
    const mats = [].concat(o.material); if (mats.every(glassy)) continue;
    const bb = new T.Box3().setFromObject(o).applyMatrix4(inv);
    if (!bb.intersectsBox(BOX) || (bb.getCenter(new T.Vector3()).x > -4.2 && o.name !== 'Merged_ext_Fuselage')) continue;
    const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal; if (!nor) continue;
    const mw = new T.Matrix4().multiplyMatrices(inv, o.matrixWorld), nm = new T.Matrix3().getNormalMatrix(mw);
    const ao = new Uint8Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mw); nn.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      if (Math.abs(nn.y) < 0.9) tx.set(0, 1, 0).cross(nn).normalize(); else tx.set(1, 0, 0).cross(nn).normalize();
      ty.copy(nn).cross(tx);
      const rot = (i * 0.618034) % 1 * 6.2832, cr = Math.cos(rot), sr = Math.sin(rot);
      const ox = p.x + nn.x * 0.003, oy = p.y + nn.y * 0.003, oz = p.z + nn.z * 0.003;
      let occ = 0;
      for (const [x0, y0, z] of dirs) {
        const x = x0 * cr - y0 * sr, y = x0 * sr + y0 * cr;
        const dx = tx.x * x + ty.x * y + nn.x * z, dy = tx.y * x + ty.y * y + nn.y * z, dz = tx.z * x + ty.z * y + nn.z * z;
        const t = cast(ox, oy, oz, dx || 1e-9, dy || 1e-9, dz || 1e-9, R);
        if (t < R) { const f = 1 - t / R; occ += 0.35 + 0.65 * f; }
      }
      ao[i] = Math.round(255 * Math.max(0.12, Math.min(1, 1 - 1.15 * occ / RAYS)));
    }
    nv += pos.count;
    let bin = ''; for (let i = 0; i < ao.length; i++) bin += String.fromCharCode(ao[i]);
    out[o.name + '#' + pos.count] = btoa(bin);
  }
  console.log('receivers', Object.keys(out).length, 'verts', nv, 'ms', (performance.now() - t0) | 0);
  const s = JSON.stringify(out);
  for (let i = 0; i < s.length; i += 200000) console.log('AOJSON ' + s.slice(i, i + 200000));
  console.log('AOEND');
})()
