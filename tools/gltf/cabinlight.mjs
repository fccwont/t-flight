// Daylight of an aircraft cabin, worked out offline and stored per vertex (read by sim/aircraft/cabinLight.js).
//
//   node tools/gltf/cabinlight.mjs <in.glb> <out.glb> --eye x,y,z [--eye x,y,z ...] [options]
//     --eye x,y,z          a head position inside the cabin, model space (give the pilot, the copilot and the rear seats)
//     --blockers f.glb@x,y,z   another model that keeps light out (the exterior), moved by x,y,z (several allowed)
//     --drop <regex>       nodes ("name|inst|obj") left out of the light calculation (they still get values)
//     --clear <regex>      materials that let light through whatever their alpha says
//     --outside <regex>    materials ("name|texture") of the aircraft's outer skin inside the same file: they keep light out
//                          but get no cabin light themselves (_LIT = 1)
//     --keepcolor <regex>  textured materials whose colour factor stays as it is. All others are brought to full
//                          brightness: FlightGear multiplies that grey in display space, here it would turn a cabin black
//     --unit 1             model units per metre
//     --split 0.09         longest edge near the eyes before refinement (m); --fine 0.022 = shortest refined edge
//     --rays 144  --bounces 4  --max 220000 (vertices)  --threads 4
//
// For every vertex 144 cosine-weighted rays are cast. A ray that leaves through a window sees the sky or the ground;
// one that meets a surface picks up the light that surface sends back (four bounces, real texture brightness).
// Attribute _LIT (4 x uint8, normalized, square-root coded so that dark corners keep their steps):
//   r = light received from a sky of brightness 1, g = the same for the ground, b = the part of it that arrived by
//   bouncing (scales the glow of sunlit seats and floors), a = open space within 25 cm (contact shading).
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

// ---------------------------------------------------------------- worker: BVH walk, side votes and light gathering
function work(D) {
  const { TR, NB, NI, ORD, FLAG, VI, EYES, EPS, NEAR } = D;
  const stack = new Int32Array(256), near = new Float64Array(256);
  let hT = 0, hI = -1, hU = 0, hV = 0, nCast = 0, nBox = 0, nTri = 0;
  // TR holds corner, edge 1, edge 2 of each triangle; both child boxes are tested at the parent, the nearer one goes first
  function cast(ox, oy, oz, dx, dy, dz, tmax, any) {
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12), ax = ix < 0 ? 3 : 0, ay = iy < 0 ? 4 : 1, az = iz < 0 ? 5 : 2, bx = 3 - ax, by = 5 - ay, bz = 7 - az, eps = EPS * 0.1;
    let sp = 0, n = 0, best = tmax, bi = -1, bu = 0, bv = 0; nCast++;
    for (;;) {
      const c = NI[n * 2 + 1], s = NI[n * 2];
      if (c) {
        nTri += c;
        for (let i = s; i < s + c; i++) {
          const ti = ORD[i], t = ti * 9, e1x = TR[t + 3], e1y = TR[t + 4], e1z = TR[t + 5], e2x = TR[t + 6], e2y = TR[t + 7], e2z = TR[t + 8];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-14 && det < 1e-14) continue;
          const id = 1 / det, sx = ox - TR[t], sy = oy - TR[t + 1], sz = oz - TR[t + 2], u = (sx * px + sy * py + sz * pz) * id;
          if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * id;
          if (v < 0 || u + v > 1) continue;
          const tt = (e2x * qx + e2y * qy + e2z * qz) * id;
          if (tt > eps && tt < best) { best = tt; bi = ti; bu = u; bv = v; if (any) { hI = ti; return true; } }
        }
      } else {
        nBox++; let o = s * 6;
        let a = (NB[o + ax] - ox) * ix, b = (NB[o + ay] - oy) * iy; if (b > a) a = b; b = (NB[o + az] - oz) * iz; if (b > a) a = b;
        let h = (NB[o + bx] - ox) * ix; b = (NB[o + by] - oy) * iy; if (b < h) h = b; b = (NB[o + bz] - oz) * iz; if (b < h) h = b;
        const la = a, lok = h >= 0 && a <= h && a < best; o += 6;
        a = (NB[o + ax] - ox) * ix; b = (NB[o + ay] - oy) * iy; if (b > a) a = b; b = (NB[o + az] - oz) * iz; if (b > a) a = b;
        h = (NB[o + bx] - ox) * ix; b = (NB[o + by] - oy) * iy; if (b < h) h = b; b = (NB[o + bz] - oz) * iz; if (b < h) h = b;
        const rok = h >= 0 && a <= h && a < best;
        if (lok) { if (rok) { if (la <= a) { near[sp] = a; stack[sp++] = s + 1; n = s; } else { near[sp] = la; stack[sp++] = s; n = s + 1; } } else n = s; continue; }
        if (rok) { n = s + 1; continue; }
      }
      do { if (!sp) { hT = best; hI = bi; hU = bu; hV = bv; return bi >= 0; } n = stack[--sp]; } while (near[sp] >= best);
    }
  }
  const seen = (x, y, z, e) => { const dx = EYES[e] - x, dy = EYES[e + 1] - y, dz = EYES[e + 2] - z, l = Math.hypot(dx, dy, dz); return !cast(x, y, z, dx / l, dy / l, dz / l, l * 0.999, true); };
  const R2 = (i, r) => { const u = (i + 0.5) / r, phi = i * 2.399963229728653, q = Math.sqrt(u); return [q * Math.cos(phi), q * Math.sin(phi), Math.sqrt(1 - u)]; };
  parentPort.on('message', (J) => {
    const { P, N, from, to } = J;
    if (J.job === 'side') {
      // which side of a sheet belongs to the cabin: the one a head position can see (+1 = normal side, -1 = back, 0 = unknown)
      for (let i = from; i < to; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]; let v = 0;
        for (let e = 0; e < EYES.length; e += 3) {
          const d = (EYES[e] - x) * nx + (EYES[e + 1] - y) * ny + (EYES[e + 2] - z) * nz, s = d >= 0 ? 1 : -1;
          if (Math.abs(d) < EPS) continue;
          if (seen(x + nx * s * EPS * 2, y + ny * s * EPS * 2, z + nz * s * EPS * 2, e)) v += s;
        }
        J.OUT[i] = Math.sign(v);
      }
    } else {
      const { S, G, B, A, HIT, BAR, ES, EG, RHO, RAYS } = J, dirs = []; for (let k = 0; k < RAYS; k++) dirs.push(R2(k, RAYS));
      for (let i = from; i < to; i++) {
        const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]; let tx, ty, tz;
        if (ny > -0.9 && ny < 0.9) { tx = nz; ty = 0; tz = -nx; } else { tx = 0; ty = -nz; tz = ny; }
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx, rot = ((i * 0.6180339887) % 1) * 6.283185, c = Math.cos(rot), s = Math.sin(rot);
        const ox = P[i * 3] + nx * EPS, oy = P[i * 3 + 1] + ny * EPS, oz = P[i * 3 + 2] + nz * EPS;
        let sk = 0, gr = 0, bs = 0, bg = 0, ao = 0;
        for (let k = 0; k < RAYS; k++) {
          const d = dirs[k], x = d[0] * c - d[1] * s, y = d[0] * s + d[1] * c, z = d[2];
          const dx = tx * x + bx * y + nx * z, dy = ty * x + by * y + ny * z, dz = tz * x + bz * y + nz * z;
          let hit = -1;
          if (cast(ox, oy, oz, dx, dy, dz, 1e9, false)) {
            if (hT < NEAR) ao += 1 - hT / NEAR;
            const f = FLAG[hI];
            if (f === 1) { // the exterior: its outer skin is in full daylight, its inner side is dark
              const t = hI * 9, e1x = TR[t + 3], e1y = TR[t + 4], e1z = TR[t + 5], e2x = TR[t + 6], e2y = TR[t + 7], e2z = TR[t + 8];
              const gx = e1y * e2z - e1z * e2y, gy = e1z * e2x - e1x * e2z, gz = e1x * e2y - e1y * e2x, gl = Math.hypot(gx, gy, gz) || 1;
              if (gx * dx + gy * dy + gz * dz < 0) { const u = 0.5 + 0.5 * gy / gl; sk += 0.5 * u; gr += 0.5 * (1 - u); }
            } else {
              hit = hI;
              if (ES) { const a = VI[hI * 3], b = VI[hI * 3 + 1], e = VI[hI * 3 + 2], w = 1 - hU - hV; bs += w * RHO[a] * ES[a] + hU * RHO[b] * ES[b] + hV * RHO[e] * ES[e]; bg += w * RHO[a] * EG[a] + hU * RHO[b] * EG[b] + hV * RHO[e] * EG[e]; }
            }
          } else { let u = (dy + 0.1) / 0.2; u = u < 0 ? 0 : u > 1 ? 1 : u; sk += u; gr += 1 - u; }
          if (HIT) { HIT[i * RAYS + k] = hit; BAR[(i * RAYS + k) * 2] = hU * 255; BAR[(i * RAYS + k) * 2 + 1] = hV * 255; }
        }
        S[i] = (sk + bs) / RAYS; G[i] = (gr + bg) / RAYS; B[i] = (bs + bg) / RAYS; A[i] = 1 - ao / RAYS;
      }
    }
    if (D.COUNT) { console.log(`rays ${nCast}, box pairs per ray ${(nBox / nCast).toFixed(0)}, triangles per ray ${(nTri / nCast).toFixed(0)}`); nCast = nBox = nTri = 0; }
    parentPort.postMessage(to - from);
  });
}

if (!isMainThread) work(workerData);
else await main();

async function main() {
  const { NodeIO } = await import('@gltf-transform/core'), { ALL_EXTENSIONS, KHRMeshQuantization } = await import('@gltf-transform/extensions'), sharp = (await import('sharp')).default;
  const pos = [], opt = { eye: [], blockers: [] }, av = process.argv.slice(2);
  for (let i = 0; i < av.length; i++) { if (!av[i].startsWith('--')) { pos.push(av[i]); continue; } const k = av[i].slice(2), v = av[++i]; if (Array.isArray(opt[k])) opt[k].push(v); else opt[k] = v; }
  try { if (opt.low) os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: runs at normal priority */ }
  const [IN, OUT_F] = pos, U = +(opt.unit || 1), SPLIT = +(opt.split || 0.09) * U, FINE = +(opt.fine || 0.022) * U, RAYS = +(opt.rays || 144), BOUNCES = +(opt.bounces || 4), MAXV = +(opt.max || 220000), TH = Math.min(+(opt.threads || 4), os.cpus().length);
  const EPS = 0.0015 * U, NEAR = 0.25 * U, dropRe = opt.drop ? new RegExp(opt.drop) : null, clearRe = opt.clear ? new RegExp(opt.clear, 'i') : null, outRe = opt.outside ? new RegExp(opt.outside, 'i') : null, keepRe = opt.keepcolor ? new RegExp(opt.keepcolor, 'i') : null;
  if (!IN || !OUT_F || !opt.eye.length) { console.error('usage: node tools/gltf/cabinlight.mjs in.glb out.glb --eye x,y,z [...]'); process.exit(2); }
  const eyes = opt.eye.flatMap((e) => e.split(',').map(Number)), t0 = Date.now(), sec = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  try { const m = await import('meshoptimizer'); await m.MeshoptDecoder.ready; io.registerDependencies({ 'meshopt.decoder': m.MeshoptDecoder }); } catch { /* not needed for plain files */ }
  const doc = await io.read(IN), root = doc.getRoot(), buf = root.listBuffers()[0] || doc.createBuffer();
  const mul = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

  // ---- textures at 128 px: brightness for the bounces, alpha to know what lets light through
  const tex = new Map();
  async function texOf(mat) {
    const t = mat?.getBaseColorTexture(); if (!t) return null; if (tex.has(t)) return tex.get(t);
    let r = null; try { const { data, info } = await sharp(Buffer.from(t.getImage())).ensureAlpha().resize(128, 128, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true }); r = { d: data, w: info.width, h: info.height }; } catch (e) { console.log('texture not readable:', t.getName() || t.getURI(), e.message); }
    tex.set(t, r); return r;
  }
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const pick = (t, u, v) => { const x = Math.min(t.w - 1, ((u % 1) + 1) % 1 * t.w | 0), y = Math.min(t.h - 1, ((v % 1) + 1) % 1 * t.h | 0); return (y * t.w + x) * 4; };

  for (const m of root.listMaterials()) {
    const f = m.getBaseColorFactor(), x = Math.max(f[0], f[1], f[2]); if (!m.getBaseColorTexture() || x >= 0.98 || x < 0.02 || keepRe?.test(m.getName())) continue;
    const s3 = f.slice(0, 3).map((v) => (v / x) ** (1 / 2.2)), hue = 1 - Math.min(...s3) > 0.4; // a faint tint is left over from the source's lamp maths, a strong one is a real colour
    console.log(`colour of ${m.getName()}: ${f.slice(0, 3).map((v) => v.toFixed(2))} -> ${hue ? 'full brightness, same hue' : 'white'}`); m.setBaseColorFactor(hue ? [f[0] / x, f[1] / x, f[2] / x, f[3]] : [1, 1, 1, f[3]]);
  }

  // ---- every primitive as plain arrays; a mesh used twice gets its own copy (each place has its own light)
  const used = new Map(); for (const n of root.listNodes()) { const m = n.getMesh(); if (m) used.set(m, (used.get(m) || 0) + 1); }
  const R = [];
  for (const node of root.listNodes()) {
    let mesh = node.getMesh(); if (!mesh) continue;
    if (used.get(mesh) > 1) { used.set(mesh, used.get(mesh) - 1); const c = doc.createMesh(mesh.getName()).setExtras(mesh.getExtras()); for (const p of mesh.listPrimitives()) { const q = p.clone(); for (const s of q.listSemantics()) q.setAttribute(s, q.getAttribute(s).clone()); if (q.getIndices()) q.setIndices(q.getIndices().clone()); c.addPrimitive(q); } node.setMesh(c); mesh = c; }
    let ud = node.getExtras() || {}; for (let p = node.getParentNode?.(); p && ud.inst == null; p = p.getParentNode?.()) ud = p.getExtras() || {};
    const id = `${node.getName()}|${ud.inst ?? ''}|${ud.obj ?? ''}`, M = node.getWorldMatrix(), dropped = !!dropRe?.test(id);
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4 || !p.getAttribute('POSITION')) continue;
      const mat = p.getMaterial(), t = await texOf(mat), attrs = {}, cnt = p.getAttribute('POSITION').getCount();
      for (const s of p.listSemantics()) { if (s === '_LIT') continue; const a = p.getAttribute(s), n = a.getElementSize(), f = new Array(cnt * n), e = []; for (let i = 0; i < cnt; i++) { a.getElement(i, e); for (let k = 0; k < n; k++) f[i * n + k] = e[k]; } attrs[s] = { n, f, src: a }; }
      const idx = p.getIndices() ? Array.from(p.getIndices().getArray()) : [...Array(cnt).keys()];
      if (!attrs.NORMAL) { const q = attrs.POSITION.f, f = new Array(cnt * 3).fill(0); for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], e = [0, 1, 2].map((k) => q[b + k] - q[a + k]), g = [0, 1, 2].map((k) => q[c + k] - q[a + k]), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) f[v + k] += n[k]; } for (let i = 0; i < cnt; i++) { const l = Math.hypot(f[i * 3], f[i * 3 + 1], f[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) f[i * 3 + k] /= l; } attrs.NORMAL = { n: 3, f, made: true }; }
      const fac = mat?.getBaseColorFactor() || [1, 1, 1, 1], blend = mat?.getAlphaMode() || 'OPAQUE', name = mat?.getName() || '', tn = mat?.getBaseColorTexture(), out = !!outRe?.test(`${name}|${tn?.getName() || ''}|${tn?.getURI() || ''}`);
      R.push({ p, mat, t, fac, attrs, idx, M, id, dropped, blend, out, two: !!mat?.getDoubleSided(), clear: !!clearRe?.test(name), glass: blend === 'BLEND' && ((fac[3] < 0.6 && !t) || /glass/i.test(name)), sc: Math.cbrt(Math.abs(M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]))) || 1 });
    }
  }
  const nv = (r) => r.attrs.POSITION.f.length / 3;
  const world = (r, i) => { const f = r.attrs.POSITION.f; return mul(r.M, f[i * 3], f[i * 3 + 1], f[i * 3 + 2]); };
  const eyeDist = (w) => { let d = 1e9; for (let e = 0; e < eyes.length; e += 3) d = Math.min(d, Math.hypot(w[0] - eyes[e], w[1] - eyes[e + 1], w[2] - eyes[e + 2])); return d / U; };
  const before = R.reduce((a, r) => a + nv(r), 0);

  // ---- edge splitting. want(r, a, b) must give the same answer for the same edge in space, so neighbours never part
  function split(r, want) {
    const names = Object.keys(r.attrs), mid = new Map(), fresh = [];
    const M = (a, b) => {
      const k = a < b ? a * 4194304 + b : b * 4194304 + a; let m = mid.get(k); if (m !== undefined) return m;
      m = nv(r); for (const s of names) { const { n, f } = r.attrs[s]; const o = f.length; for (let c = 0; c < n; c++) f.push((f[a * n + c] + f[b * n + c]) / 2); if (s === 'NORMAL') { const l = Math.hypot(f[o], f[o + 1], f[o + 2]) || 1; f[o] /= l; f[o + 1] /= l; f[o + 2] /= l; } }
      if (r.side) r.side.push(r.side[a] || r.side[b]); fresh.push(m); mid.set(k, m); return m;
    };
    const out = [], ix = r.idx;
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t], b = ix[t + 1], c = ix[t + 2], ab = want(r, a, b), bc = want(r, b, c), ca = want(r, c, a), n = ab + bc + ca;
      if (!n) { out.push(a, b, c); continue; }
      if (n === 3) { const x = M(a, b), y = M(b, c), z = M(c, a); out.push(a, x, z, x, b, y, z, y, c, x, y, z); continue; }
      if (n === 1) { if (ab) { const m = M(a, b); out.push(a, m, c, m, b, c); } else if (bc) { const m = M(b, c); out.push(a, b, m, a, m, c); } else { const m = M(c, a); out.push(a, b, m, m, b, c); } continue; }
      const [p, q, s] = !ca ? [a, b, c] : !ab ? [b, c, a] : [c, a, b], x = M(p, q), y = M(q, s); out.push(x, q, y, p, x, y, p, y, s);
    }
    r.idx = out; return fresh;
  }
  const byLength = (r, a, b) => {
    const p = world(r, a), q = world(r, b), l = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), d = eyeDist([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]);
    return l > SPLIT * (d < 1.7 ? 1 : d < 3.5 ? 2.4 : 8);
  };
  for (const r of R) if (!r.glass && !r.dropped && !r.out) for (let k = 0; k < 7; k++) if (!split(r, byLength).length) break;
  const total = () => R.reduce((a, r) => a + nv(r), 0);
  console.log(`${R.length} parts, vertices ${before} -> ${total()}  ${sec()}`);

  // ---- what stops the light: every triangle that is not see-through
  const alphaAt = (r, vs) => {
    if (r.clear || r.glass) return 0; if (r.blend === 'OPAQUE') return 1; if (!r.t || !r.attrs.TEXCOORD_0) return r.fac[3];
    const f = r.attrs.TEXCOORD_0.f; let s = 0, n = 0; for (const [a, b, c] of [[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4]]) { const w = a + b + c, u = (a * f[vs[0] * 2] + b * f[vs[1] * 2] + c * f[vs[2] * 2]) / w, v = (a * f[vs[0] * 2 + 1] + b * f[vs[1] * 2 + 1] + c * f[vs[2] * 2 + 1]) / w; s += r.t.d[pick(r.t, u, v) + 3] / 255; n++; } return s / n * r.fac[3];
  };
  const tris = [], vi = [], flag = []; let off = 0;
  for (const r of R) {
    r.off = off; off += nv(r); if (r.dropped || r.glass) continue;
    for (let t = 0; t < r.idx.length; t += 3) { const v = [r.idx[t], r.idx[t + 1], r.idx[t + 2]]; if (alphaAt(r, v) < 0.55) continue; for (const i of v) { const w = world(r, i); tris.push(w[0], w[1], w[2]); vi.push(r.off + i); } flag.push(r.out ? 1 : 0); }
  }
  const own = flag.length;
  for (const b of opt.blockers) {
    const [f, at = '0,0,0'] = b.split('@'), o = at.split(',').map(Number), d2 = await io.read(f);
    for (const n of d2.getRoot().listNodes()) { const me = n.getMesh(); if (!me) continue; const M = n.getWorldMatrix(); for (const p of me.listPrimitives()) { const mt = p.getMaterial(); if (mt && (mt.getAlphaMode() === 'BLEND' || /glass|window/i.test(mt.getName()) || clearRe?.test(mt.getName()))) continue; const a = p.getAttribute('POSITION'), ix = p.getIndices(), c = ix ? ix.getCount() : a.getCount(), e = []; for (let i = 0; i < c - (c % 3); i++) { a.getElement(ix ? ix.getScalar(i) : i, e); const w = mul(M, e[0], e[1], e[2]); tris.push(w[0] + (o[0] || 0), w[1] + (o[1] || 0), w[2] + (o[2] || 0)); vi.push(0); if (i % 3 === 2) flag.push(1); } } }
  }
  const NT = flag.length, sh = (T, n) => new T(new SharedArrayBuffer(Math.max(4, n * T.BYTES_PER_ELEMENT)));
  const TR = sh(Float32Array, NT * 9), VI = sh(Uint32Array, NT * 3), FLAG = sh(Uint8Array, NT), ORD = sh(Uint32Array, NT); TR.set(tris); VI.set(vi); FLAG.set(flag); tris.length = vi.length = 0;
  // BVH: binned surface-area splits, children stored next to each other
  const cen = new Float32Array(NT * 3), nb = [], ni = []; for (let i = 0; i < NT; i++) { ORD[i] = i; for (let k = 0; k < 3; k++) cen[i * 3 + k] = (TR[i * 9 + k] + TR[i * 9 + 3 + k] + TR[i * 9 + 6 + k]) / 3; }
  const grow = (b, t) => { for (let v = 0; v < 9; v += 3) for (let k = 0; k < 3; k++) { const q = TR[t * 9 + v + k]; if (q < b[k]) b[k] = q; if (q > b[k + 3]) b[k + 3] = q; } }, area = (b) => { const x = b[3] - b[0], y = b[4] - b[1], z = b[5] - b[2]; return x < 0 ? 0 : x * y + y * z + z * x; }, none = () => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  ni.push(0, 0); nb.push(0, 0, 0, 0, 0, 0); const todo = [[0, 0, NT]];
  while (todo.length) {
    const [id, s, e] = todo.pop(), bb = none(), cb = none(); for (let i = s; i < e; i++) { grow(bb, ORD[i]); for (let k = 0; k < 3; k++) { const q = cen[ORD[i] * 3 + k]; if (q < cb[k]) cb[k] = q; if (q > cb[k + 3]) cb[k + 3] = q; } }
    for (let k = 0; k < 6; k++) nb[id * 6 + k] = bb[k];
    let best = 1e30, bk = -1, bs = 0; const BIN = 12;
    if (e - s > 3) for (let k = 0; k < 3; k++) {
      const w = cb[k + 3] - cb[k]; if (w < 1e-9) continue; const n = new Array(BIN).fill(0), bx = Array.from({ length: BIN }, none);
      for (let i = s; i < e; i++) { const j = Math.min(BIN - 1, (cen[ORD[i] * 3 + k] - cb[k]) / w * BIN | 0); n[j]++; grow(bx[j], ORD[i]); }
      const L = [], b = none(); let c = 0; for (let j = 0; j < BIN - 1; j++) { c += n[j]; for (let q = 0; q < 3; q++) { b[q] = Math.min(b[q], bx[j][q]); b[q + 3] = Math.max(b[q + 3], bx[j][q + 3]); } L.push(c * area(b)); }
      const d = none(); c = 0; for (let j = BIN - 1; j > 0; j--) { c += n[j]; for (let q = 0; q < 3; q++) { d[q] = Math.min(d[q], bx[j][q]); d[q + 3] = Math.max(d[q + 3], bx[j][q + 3]); } const cost = L[j - 1] + c * area(d); if (cost < best) { best = cost; bk = k; bs = j; } }
    }
    if (bk < 0 || (e - s <= 8 && best >= (e - s) * area(bb))) { if (e - s > 3 && bk < 0 && e - s > 16) { const m = (s + e) >> 1, l = ni.length / 2; ni.push(0, 0, 0, 0); nb.push(...new Array(12).fill(0)); ni[id * 2] = l; ni[id * 2 + 1] = 0; todo.push([l, s, m], [l + 1, m, e]); } else { ni[id * 2] = s; ni[id * 2 + 1] = e - s; } continue; }
    const w = cb[bk + 3] - cb[bk]; let i = s, j = e - 1; while (i <= j) { if (Math.min(BIN - 1, (cen[ORD[i] * 3 + bk] - cb[bk]) / w * BIN | 0) < bs) i++; else { const q = ORD[i]; ORD[i] = ORD[j]; ORD[j] = q; j--; } }
    const m = i > s && i < e ? i : (s + e) >> 1, l = ni.length / 2; ni.push(0, 0, 0, 0); nb.push(...new Array(12).fill(0)); ni[id * 2] = l; ni[id * 2 + 1] = 0; todo.push([l, s, m], [l + 1, m, e]);
  }
  const NB = sh(Float32Array, nb.length), NI = sh(Int32Array, ni.length); NB.set(nb); NI.set(ni);
  for (let t = 0; t < NT * 9; t += 9) for (let k = 0; k < 3; k++) { TR[t + 3 + k] -= TR[t + k]; TR[t + 6 + k] -= TR[t + k]; } // corner + two edges, as the rays want it
  console.log(`light is stopped by ${own} own + ${NT - own} outside triangles, ${NI.length / 2} boxes  ${sec()}`);

  const EYES = sh(Float32Array, eyes.length); EYES.set(eyes);
  const pool = Array.from({ length: TH }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { TR, NB, NI, ORD, FLAG, VI, EYES, EPS, NEAR, COUNT: !!opt.count } }));
  const run = (n, job) => new Promise((ok, bad) => { let next = 0, left = 0; const CH = 1500, feed = (w) => { if (next >= n) return; const from = next, to = next = Math.min(n, next + CH); left++; w.postMessage({ ...job, from, to }); }; for (const w of pool) { w.removeAllListeners('message'); w.removeAllListeners('error'); w.on('error', bad); w.on('message', () => { left--; feed(w); if (!left && next >= n) ok(); }); feed(w); } if (!n) ok(); });

  // ---- receivers: the point is pulled a little into its own triangles so that corners do not start inside a wall
  const adj = (r) => { const c = new Float32Array(nv(r) * 4), f = r.attrs.POSITION.f; for (let t = 0; t < r.idx.length; t += 3) { const v = [r.idx[t], r.idx[t + 1], r.idx[t + 2]]; for (let k = 0; k < 3; k++) { const m = (f[v[0] * 3 + k] + f[v[1] * 3 + k] + f[v[2] * 3 + k]) / 3; for (const i of v) c[i * 4 + k] += m; } for (const i of v) c[i * 4 + 3]++; } return c; };
  function place(list) { // list of [r, vertex numbers] -> P, N in model space of the whole
    const n = list.reduce((a, [, v]) => a + v.length, 0), P = sh(Float32Array, n * 3), N = sh(Float32Array, n * 3); let o = 0;
    for (const [r, vs] of list) {
      const c = adj(r), f = r.attrs.POSITION.f, q = r.attrs.NORMAL.f, M = r.M;
      for (const i of vs) {
        const w = c[i * 4 + 3], m = w ? [0, 1, 2].map((k) => f[i * 3 + k] * 0.86 + c[i * 4 + k] / w * 0.14) : [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]], p = mul(M, m[0], m[1], m[2]), sg = r.side ? r.side[i] || 1 : 1;
        const x = q[i * 3], y = q[i * 3 + 1], z = q[i * 3 + 2]; let nx = M[0] * x + M[4] * y + M[8] * z, ny = M[1] * x + M[5] * y + M[9] * z, nz = M[2] * x + M[6] * y + M[10] * z; const l = (Math.hypot(nx, ny, nz) || 1) * sg;
        P.set(p, o * 3); N.set([nx / l, ny / l, nz / l], o * 3); o++;
      }
    }
    return { P, N, n };
  }
  const all = R.filter((r) => !r.glass && !r.out), range = (n) => Array.from({ length: n }, (_, i) => i);
  { // side votes for sheets drawn from both sides; unknown vertices follow their neighbours, then the whole part
    const L = all.filter((r) => r.two).map((r) => [r, range(nv(r))]), { P, N, n } = place(L), V = sh(Int8Array, n); await run(n, { job: 'side', P, N, OUT: V }); let o = 0, back = 0, un = 0;
    for (const [r, vs] of L) {
      const s = Array.from(V.subarray(o, o + vs.length)); o += vs.length;
      for (let k = 0; k < 40; k++) { let ch = 0; for (let t = 0; t < r.idx.length; t += 3) { const v = [r.idx[t], r.idx[t + 1], r.idx[t + 2]], g = v.reduce((a, i) => a + s[i], 0); if (g) for (const i of v) if (!s[i]) { s[i] = Math.sign(g); ch++; } } if (!ch) break; }
      const maj = Math.sign(s.reduce((a, b) => a + b, 0)) || 1; for (let i = 0; i < s.length; i++) { if (!s[i]) { s[i] = maj; un++; } if (s[i] < 0) back++; } r.side = s;
    }
    console.log(`two-sided vertices ${n}, seen from the back ${back}, not seen at all ${un}  ${sec()}`);
  }
  // ---- first solution on the even mesh: direct light, then the bounces between its vertices
  const L0 = R.map((r) => [r, r.glass || r.out ? [] : range(nv(r))]), n0 = off, RHO = sh(Float32Array, n0), ES = sh(Float32Array, n0), EG = sh(Float32Array, n0);
  for (const r of all) { const uv = r.attrs.TEXCOORD_0?.f, g = 0.2126 * r.fac[0] + 0.7152 * r.fac[1] + 0.0722 * r.fac[2]; for (let i = 0; i < nv(r); i++) { let l = g; if (r.t && uv) { const o = pick(r.t, uv[i * 2], uv[i * 2 + 1]), d = r.t.d; l *= 0.2126 * lin(d[o]) + 0.7152 * lin(d[o + 1]) + 0.0722 * lin(d[o + 2]); } RHO[r.off + i] = Math.min(0.8, l); } }
  const arr = (n) => ({ S: sh(Float32Array, n), G: sh(Float32Array, n), B: sh(Float32Array, n), A: sh(Float32Array, n) });
  {
    const { P, N, n } = place(L0.filter(([, v]) => v.length)), O = arr(n), rb = Math.min(RAYS, 72, Math.max(40, Math.floor(20e6 / n))), HIT = sh(Int32Array, n * rb), BAR = sh(Uint8Array, n * rb * 2);
    await run(n, { job: 'light', P, N, ...O, HIT, BAR, RAYS: rb });
    const map = new Uint32Array(n); let o = 0; for (const [r, v] of L0) for (const i of v) map[o++] = r.off + i;
    for (let i = 0; i < n; i++) { ES[map[i]] = O.S[i]; EG[map[i]] = O.G[i]; }
    for (let b = 0; b < BOUNCES; b++) {
      const S2 = new Float32Array(n), G2 = new Float32Array(n);
      for (let i = 0; i < n; i++) { let s = 0, g = 0; for (let k = i * rb; k < (i + 1) * rb; k++) { const h = HIT[k]; if (h < 0) continue; const x = VI[h * 3], y = VI[h * 3 + 1], z = VI[h * 3 + 2], u = BAR[k * 2] / 255, v = BAR[k * 2 + 1] / 255, w = 1 - u - v; s += w * RHO[x] * ES[x] + u * RHO[y] * ES[y] + v * RHO[z] * ES[z]; g += w * RHO[x] * EG[x] + u * RHO[y] * EG[y] + v * RHO[z] * EG[z]; } S2[i] = O.S[i] + s / rb; G2[i] = O.G[i] + g / rb; }
      for (let i = 0; i < n; i++) { ES[map[i]] = S2[i]; EG[map[i]] = G2[i]; }
    }
    console.log(`first light solution, ${rb} rays  ${sec()}`);
  }
  // ---- final gather (all bounces come from the solution above) with refinement where the light changes quickly
  let L = L0.filter(([, v]) => v.length); for (const [r] of L) r.lit = [];
  const code = (r, i) => Math.sqrt(Math.max(0, r.lit[i * 4] + r.lit[i * 4 + 1])), key = (w) => `${Math.round(w[0] / EPS * 3)},${Math.round(w[1] / EPS * 3)},${Math.round(w[2] / EPS * 3)}`;
  for (let pass = 0; ; pass++) {
    const { P, N, n } = place(L), O = arr(n); await run(n, { job: 'light', P, N, ...O, ES, EG, RHO, RAYS }); let o = 0;
    for (const [r, vs] of L) for (const i of vs) { r.lit[i * 4] = O.S[o]; r.lit[i * 4 + 1] = O.G[o]; r.lit[i * 4 + 2] = O.B[o]; r.lit[i * 4 + 3] = O.A[o]; o++; }
    console.log(`pass ${pass}: ${n} points, vertices ${total()}  ${sec()}`);
    if (pass === 3 || total() > MAXV) break;
    const mark = new Set(), thr = 0.055 + pass * 0.02;
    const edge = (r, a, b) => { const p = world(r, a), q = world(r, b); r.kc ??= new Map(); const ka = key(p), kb = key(q); return ka < kb ? ka + '/' + kb : kb + '/' + ka; };
    for (const r of all) {
      if (r.dropped || r.id.length > 400) continue;
      for (let t = 0; t < r.idx.length; t += 3) for (let k = 0; k < 3; k++) {
        const a = r.idx[t + k], b = r.idx[t + (k + 1) % 3], d = Math.max(Math.abs(code(r, a) - code(r, b)), 0.6 * Math.abs(r.lit[a * 4 + 3] - r.lit[b * 4 + 3])); if (d < thr) continue;
        const p = world(r, a), q = world(r, b), len = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), far = eyeDist(p); if (len < FINE * 2 * (far < 1.5 ? 1 : far < 3 ? 2 : 6)) continue; mark.add(edge(r, a, b));
      }
    }
    if (!mark.size) break;
    L = []; for (const r of all) { if (r.dropped) continue; const f = split(r, (q, a, b) => mark.has(edge(q, a, b))); if (f.length) L.push([r, f]); }
    if (!L.length) break;
  }
  for (const w of pool) w.terminate();

  // ---- ray noise out (litsmooth.mjs keeps the real edges), then write
  doc.createExtension(KHRMeshQuantization).setRequired(true); let mean = 0, cntAll = 0; const { smoothLit } = await import('./litsmooth.mjs');
  for (const r of R) {
    const n = nv(r), out = new Uint8Array(n * 4).fill(255);
    if (!r.glass && !r.out) {
      const c = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) { const x = r.lit[i] || 0; c[i] = Math.sqrt(Math.min(1, Math.max(0, x))); if (i % 4 < 2) mean += x; }
      const S = smoothLit(r.attrs.POSITION.f, r.attrs.NORMAL.f, r.idx, c); for (let i = 0; i < n * 4; i++) out[i] = Math.round(255 * Math.min(1, Math.max(0, S[i])));
      cntAll += n;
    }
    for (const s of Object.keys(r.attrs)) {
      const { n: size, f } = r.attrs[s];
      if (s === 'NORMAL') { const q = new Int8Array(f.length); for (let i = 0; i < q.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(f[i] * 127))); r.p.setAttribute(s, doc.createAccessor().setType('VEC3').setArray(q).setNormalized(true).setBuffer(buf)); }
      else r.p.setAttribute(s, doc.createAccessor().setType(['SCALAR', 'VEC2', 'VEC3', 'VEC4'][size - 1]).setArray(new Float32Array(f)).setBuffer(buf));
    }
    r.p.setAttribute('_LIT', doc.createAccessor().setType('VEC4').setArray(out).setNormalized(true).setBuffer(buf));
    r.p.setIndices(doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? new Uint32Array(r.idx) : new Uint16Array(r.idx)).setBuffer(buf));
  }
  for (const a of root.listAccessors()) if (!a.listParents().some((p) => p !== root)) a.dispose();
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose();
  await io.write(OUT_F, doc);
  console.log(`written ${OUT_F} ${(fs.statSync(OUT_F).size / 1e6).toFixed(1)} MB, mean light ${(mean / cntAll).toFixed(3)}  ${sec()}`);
  process.exit(0);
}
