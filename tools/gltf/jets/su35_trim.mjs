// Trim of the Su-35S office, called from su35_pit.mjs before the pictures are packed: quilted insulation on the side walls and on
// the seat pan, darker K-36 seat, hidden faces of the tub away (outer walls, floor under the seat).
const T = 0.07; // one tile of the quilt, metres
const box = (P, I, t) => { const lo = [9, 9, 99], hi = [-9, -9, -99]; for (let k = 0; k < 3; k++) { const q = P[I[t + k]]; for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], q[j]); hi[j] = Math.max(hi[j], q[j]); } } return [lo, hi]; };
const nor = (P, I, t) => { const [a, b, c] = [P[I[t]], P[I[t + 1]], P[I[t + 2]]], e = a.map((x, k) => b[k] - x), g = a.map((x, k) => c[k] - x), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], l = Math.hypot(...n) || 1; return n.map((x) => x / l); };
function world(n, p) { const m = n.getWorldMatrix(), A = p.getAttribute('POSITION'), v = [], P = []; for (let i = 0; i < A.getCount(); i++) { A.getElement(i, v); P.push([0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k])); } return P; }
// connected pieces (by place): corner -> piece, piece -> box
function pieces(P, I) { const id = new Map(), up = [], f = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, K = P.map((q) => { const k = q.map((x) => Math.round(x * 2000)).join(); if (!id.has(k)) { id.set(k, up.length); up.push(up.length); } return id.get(k); }); for (let i = 0; i < I.length; i += 3) for (let k = 1; k < 3; k++) { const a = f(K[I[i]]), b = f(K[I[i + k]]); if (a !== b) up[a] = b; } const B = new Map(); for (let i = 0; i < I.length; i++) { const r = f(K[I[i]]), q = P[I[i]], b = B.get(r) || B.set(r, { lo: [9, 9, 99], hi: [-9, -9, -99], n: 0 }).get(r); b.n++; for (let k = 0; k < 3; k++) { b.lo[k] = Math.min(b.lo[k], q[k]); b.hi[k] = Math.max(b.hi[k], q[k]); } } return { of: (i) => B.get(f(K[i])), all: B }; }

// diamonds with a soft bulge, sewn along the lines, coarse weave
async function tile(sharp, N = 256) {
  const px = Buffer.alloc(N * N * 3), fr = (x) => x - Math.floor(x), h = (x, y) => (Math.sin(Math.PI * fr(x + y)) * Math.sin(Math.PI * fr(x - y))) ** 0.45; let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647); const nz = Array.from({ length: N * N }, rnd);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, u = fr(x + y), v = fr(x - y), du = Math.min(u, 1 - u), dv = Math.min(v, 1 - v), d = Math.min(du, dv), a = h(x, y), g = h(x, y + 0.02) - h(x, y - 0.02), along = du < dv ? v : u;
    let k = 0.62 + 0.3 * a + 0.55 * g; if (d < 0.016) k = fr(along * 14) < 0.62 ? 0.8 : 0.4; else if (d < 0.05) k *= 0.8 + (4 * d); k *= 1 + 0.05 * Math.sin((i * Math.PI) / 2) * Math.sin((j * Math.PI) / 2) + (nz[j * N + i] - 0.5) * 0.07; const c = Math.max(0, Math.min(255, k * 255)); px.fill(c, (j * N + i) * 3, (j * N + i) * 3 + 3);
  }
  return new Uint8Array(await sharp(px, { raw: { width: N, height: N, channels: 3 } }).png().toBuffer());
}

export async function trim(doc, sharp, { box: noBox = true } = {}) {
  const R = doc.getRoot(), buf = R.listBuffers()[0], acc = (a, k) => doc.createAccessor().setBuffer(buf).setType(k).setArray(a), tex = doc.createTexture('su35_quilt').setImage(await tile(sharp)).setMimeType('image/png'), mats = {};
  const quiltMat = (ds) => (mats[ds] ||= doc.createMaterial(`su35_quilt${ds ? '_ds' : ''}`).setDoubleSided(ds).setMetallicFactor(0).setRoughnessFactor(0.92).setBaseColorTexture(tex)), out = { quilt: 0, gone: 0, seat: 0 };
  // triangles of p for which pick() is true move into a primitive of their own; uv: metres on the surface, col: linear colour
  const quilt = (n, p, pick, uv, col) => {
    const P = world(n, p), I = p.getIndices().getArray(), N = p.getAttribute('NORMAL'), keep = [], q = []; for (let t = 0; t < I.length; t += 3) (pick(P, I, t) ? q : keep).push(I[t], I[t + 1], I[t + 2]); if (!q.length) return; const M = new Map(), pos = [], nr = [], tx = [], cl = [], ix = [], A = p.getAttribute('POSITION'), v = [];
    for (let t = 0; t < q.length; t += 3) { const g = nor(P, q, t); for (let k = 0; k < 3; k++) { const j = q[t + k], w = uv(P[j], g), key = `${j}|${w.map((x) => x.toFixed(4))}`; let i = M.get(key); if (i === undefined) { i = M.size; M.set(key, i); A.getElement(j, v); pos.push(...v.slice(0, 3)); N.getElement(j, v); nr.push(...v.slice(0, 3)); tx.push(w[0] / T, w[1] / T); cl.push(...col, 1); } ix.push(i); } }
    n.getMesh().addPrimitive(doc.createPrimitive().setMaterial(quiltMat(p.getMaterial().getDoubleSided())).setIndices(acc(new Uint32Array(ix), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(pos), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(nr), 'VEC3')).setAttribute('TEXCOORD_0', acc(new Float32Array(tx), 'VEC2')).setAttribute('COLOR_0', acc(new Float32Array(cl), 'VEC4')));
    out.quilt += q.length / 3; if (keep.length) p.setIndices(acc(new Uint32Array(keep), 'SCALAR')); else n.getMesh().removePrimitive(p);
  };
  const cut = (n, p, gone) => { const P = world(n, p), I = p.getIndices().getArray(), keep = []; for (let t = 0; t < I.length; t += 3) if (gone(P, I, t)) out.gone++; else keep.push(I[t], I[t + 1], I[t + 2]); p.setIndices(acc(new Uint32Array(keep), 'SCALAR')); };
  const GREY = [0.2, 0.2, 0.178], KHAKI = [0.092, 0.078, 0.052];
  for (const n of R.listNodes()) {
    if (!n.getMesh()) continue; const e = n.getExtras(), key = `${e.inst || ''}|${e.obj || ''}`; if (noBox && key === 'panel|Plane') { n.dispose(); continue; }
    for (const p of n.getMesh().listPrimitives()) {
      const name = p.getMaterial()?.getName() || '';
      if (key === 'panel|Panel.Main') { cut(n, p, (P, I, t) => { const [a, b] = box(P, I, t); return Math.abs(nor(P, I, t)[0]) > 0.95 && b[1] < 0.86 && (a[0] > 0.5 || b[0] < -0.5); }); quilt(n, p, (P, I, t) => { const [a] = box(P, I, t); return a[1] > 0.862 && a[0] < -0.43 && Math.abs(nor(P, I, t)[0]) > 0.6; }, (q) => [q[2], q[1] * 1.12], GREY); }
      if (key === 'panel|Plane-cockpit-GND') { cut(n, p, (P, I, t) => box(P, I, t)[0][2] > 5.06); const C = p.getAttribute('COLOR_0'); if (C) for (let i = 0; i < C.getCount(); i++) C.setElement(i, C.getElementSize() > 3 ? [0.02, 0.022, 0.024, 1] : [0.02, 0.022, 0.024]); }
      if (!/^static/.test(n.getName())) continue;
      // stabiliser tubes behind the shoulders of the seat: steel instead of magenta caps and white ends
      if (p.getAttribute('COLOR_0')) { const C = p.getAttribute('COLOR_0'), P = world(n, p), v = []; for (let i = 0; i < P.length; i++) { const [x, y, z] = P[i], ax = Math.abs(x); if (ax < 0.2 || ax > 0.46 || y < 1.08 || y > 1.28 || z < 5.6 || z > 6.02) continue; C.getElement(i, v); const red = v[0] > 0.08 && v[1] < v[0] * 0.3; if (red || Math.min(v[0], v[1], v[2]) > 0.4) { const g = red ? 0.055 : 0.17; v[0] = g; v[1] = g * 1.03; v[2] = g * 1.05; C.setElement(i, v); out.seat++; } } }
      if (/Cockpit-Fabric/.test(name)) { quilt(n, p, () => true, (q) => [q[2], q[1] * 1.26], GREY); continue; }
      // seat: pan quilted, back cushions khaki, frame dark grey instead of white
      const P = world(n, p), I = p.getIndices().getArray(), S = pieces(P, I), is = (b) => Math.abs(b.lo[0] + b.hi[0]) < 0.62 && b.hi[0] - b.lo[0] < 0.62 && b.lo[1] > 0.2 && b.hi[1] < 1.85 && b.lo[2] + b.hi[2] > 9.92 && b.lo[2] > 4.86, near = (b, lo, hi) => b.lo.every((x, k) => Math.abs(x - lo[k]) < 0.035) && b.hi.every((x, k) => Math.abs(x - hi[k]) < 0.035); if (![...S.all.values()].some(is)) continue;
      const C = p.getAttribute('COLOR_0'), K = new Float32Array(P.length * 4), v = [], back = (b) => near(b, [-0.21, 0.52, 5.4], [0.23, 1.14, 5.67]) || near(b, [-0.21, 1.05, 5.67], [0.23, 1.41, 5.97]), used = new Set(I); let hit = 0;
      for (let i = 0; i < P.length; i++) { let c = [1, 1, 1, 1]; if (C) { C.getElement(i, v); c = [v[0], v[1], v[2], v[3] ?? 1]; } if (used.has(i)) { const b = S.of(i); if (is(b) && b.n > 9) { const mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]); if (back(b)) { c = [c[0] * 0.95, c[1] * 0.6, c[2] * 0.42, c[3]]; hit++; } else if (near(b, [-0.25, 0.49, 4.95], [0.27, 0.63, 5.44])) { c = [c[0] * 0.13, c[1] * 0.1, c[2] * 0.07, c[3]]; hit++; } else if (near(b, [-0.093, 0.595, 4.965], [0.115, 0.655, 5.159])) { c = [0.05, 0.045, 0.032, c[3]]; hit++; } else if (mx > 0.12 && mx - mn < mx * 0.35) { const k = mx > 0.7 ? 0.1 : 0.2; c = [c[0] * k, c[1] * k, c[2] * k, c[3]]; hit++; } } } K.set(c, i * 4); }
      if (hit) { p.setAttribute('COLOR_0', acc(K, 'VEC4')); out.seat += hit; } quilt(n, p, (Q, J, t) => near(S.of(J[t]), [-0.24, 0.49, 4.95], [0.27, 0.65, 5.42]), (q, g) => (Math.abs(g[1]) > 0.55 ? [q[0], q[2]] : Math.abs(g[0]) > 0.6 ? [q[2], q[1]] : [q[0], q[1]]), KHAKI);
    }
  }
  // the quilted walls end where the edges of the new front panel begin (seen from the seat), not in front of it
  const tuck = (x, z) => (Math.abs(x) < 0.3 ? z : Math.max(z, x < 0 ? 4.71 : 4.662));
  for (const n of R.listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) if (/su35_quilt/.test(p.getMaterial()?.getName() || '')) { const A = p.getAttribute('POSITION'), P = world(n, p), v = []; for (let i = 0; i < P.length; i++) { const d = tuck(P[i][0], P[i][2]) - P[i][2]; if (d) { A.getElement(i, v); v[2] += d; A.setElement(i, v); } } }
  console.log(`trim: ${out.quilt} triangles quilted, ${out.gone} hidden ones gone, ${out.seat} corners of the seat recoloured`);
}
