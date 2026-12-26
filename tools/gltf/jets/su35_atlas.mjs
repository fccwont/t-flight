// One picture for many: the patches of several textures that triangles really use move together into one tight sheet; materials
// that are then equal become one (less graphics memory, less draw calls). Called from su35_pit.mjs and su35_ext.mjs.
//   await repack(doc, sharp, { tex: /regex of texture names/, name: 'atlas', width: 4096, pad: 6, scale: (texture name) => 1 })
const CELL = 16;

function pack(L, W) { // skyline, lowest place first; returns the height
  let S = [{ x: 0, y: 0, w: W }], top = 0;
  for (const r of [...L].sort((a, b) => b.h - a.h || b.w - a.w)) {
    let best = null;
    for (let i = 0; i < S.length; i++) { const x = S[i].x; if (x + r.w > W) break; let y = 0, left = r.w; for (let k = i; left > 0; k++) { y = Math.max(y, S[k].y); left -= S[k].w; } if (!best || y < best.y) best = { x, y }; }
    if (!best) throw new Error(`patch ${r.w} wider than the sheet`);
    r.x = best.x; r.y = best.y; top = Math.max(top, r.y + r.h);
    const N = []; for (const s of S) { const a = s.x, b = s.x + s.w, c = r.x, d = r.x + r.w; if (b <= c || a >= d) { N.push(s); continue; } if (a < c) N.push({ x: a, y: s.y, w: c - a }); if (b > d) N.push({ x: d, y: s.y, w: b - d }); } N.push({ x: r.x, y: r.y + r.h, w: r.w }); N.sort((p, q) => p.x - q.x);
    S = []; for (const s of N) { const l = S[S.length - 1]; if (l && l.y === s.y && l.x + l.w === s.x) l.w += s.w; else S.push(s); }
  }
  return top;
}

export async function repack(doc, sharp, { tex, name = 'atlas', width = 4096, pad = 6, scale = () => 1, merge = /./ }) {
  const R = doc.getRoot(), T = new Map(), buf = R.listBuffers()[0], prims = [];
  for (const g of R.listMeshes()) for (const p of g.listPrimitives()) { const t = p.getMaterial()?.getBaseColorTexture(); if (t && tex.test(t.getName()) && p.getAttribute('TEXCOORD_0')) { prims.push([p, t]); if (!T.has(t)) T.set(t, null); } }
  for (const t of T.keys()) { const k = scale(t.getName()); let im = sharp(t.getImage()).ensureAlpha(); const m = await im.metadata(), W = Math.max(4, Math.round(m.width * k)), H = Math.max(4, Math.round(m.height * k)); if (k !== 1) im = im.resize(W, H, { fit: 'fill', kernel: 'lanczos3' }); const n = Math.ceil(W / CELL), q = Math.ceil(H / CELL); T.set(t, { W, H, n, q, px: await im.raw().toBuffer(), up: new Int32Array(n * q).fill(-1) }); }
  const find = (o, i) => { while (o.up[i] !== i) { o.up[i] = o.up[o.up[i]]; i = o.up[i]; } return i; }, cl = (v) => Math.max(0, Math.min(1, v)), u = [[], [], []]; let out = 0;
  // triangles join the cells they lie on
  for (const [p, t] of prims) { const o = T.get(t), A = p.getAttribute('TEXCOORD_0'), I = p.getIndices(); for (let i = 0; i < I.getCount(); i += 3) { let a = 9e9, b = 9e9, c = -9e9, d = -9e9; for (let k = 0; k < 3; k++) { A.getElement(I.getScalar(i + k), u[k]); if (u[k][0] < -0.002 || u[k][0] > 1.002 || u[k][1] < -0.002 || u[k][1] > 1.002) out++; const x = cl(u[k][0]) * o.W, y = cl(u[k][1]) * o.H; a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
    const x0 = Math.max(0, Math.floor((a - 1) / CELL)), y0 = Math.max(0, Math.floor((b - 1) / CELL)), x1 = Math.min(o.n - 1, Math.floor((c + 1) / CELL)), y1 = Math.min(o.q - 1, Math.floor((d + 1) / CELL)), s = y0 * o.n + x0; if (o.up[s] < 0) o.up[s] = s; let r = find(o, s); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const j = y * o.n + x; if (o.up[j] < 0) o.up[j] = r; else { const e = find(o, j); if (e !== r) o.up[e] = r; } } } }
  // boxes of the patches; those that overlap become one
  const all = []; for (const o of T.values()) { const M = new Map(); for (let j = 0; j < o.up.length; j++) { if (o.up[j] < 0) continue; const r = find(o, j), x = j % o.n, y = Math.floor(j / o.n), b = M.get(r) || M.set(r, [x, y, x, y, [r]]).get(r); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
    let B = [...M.values()], hit = true; while (hit) { hit = false; for (let i = 0; i < B.length && !hit; i++) for (let k = i + 1; k < B.length; k++) { const a = B[i], b = B[k]; if (a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]) { B[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3]), [...a[4], ...b[4]]]; B.splice(k, 1); hit = true; break; } } }
    o.box = new Map(); for (const b of B) { const sx = Math.max(0, b[0] * CELL - pad), sy = Math.max(0, b[1] * CELL - pad), r = { o, sx, sy, w: Math.min(o.W, (b[2] + 1) * CELL + pad) - sx, h: Math.min(o.H, (b[3] + 1) * CELL + pad) - sy }; all.push(r); for (const k of b[4]) o.box.set(k, r); } }
  const H = Math.ceil(pack(all, width) / 16) * 16, px = Buffer.alloc(width * H * 4); for (let i = 0; i < px.length; i += 4) { px[i] = 70; px[i + 1] = 84; px[i + 2] = 92; px[i + 3] = 255; }
  for (const r of all) for (let y = 0; y < r.h; y++) r.o.px.copy(px, ((r.y + y) * width + r.x) * 4, ((r.sy + y) * r.o.W + r.sx) * 4, ((r.sy + y) * r.o.W + r.sx + r.w) * 4);
  // new places
  const seen = new Map(), v = []; for (const [p, t] of prims) { const o = T.get(t), A = p.getAttribute('TEXCOORD_0'), k = seen.get(A) || seen.set(A, new Map()).get(A); if (!k.has(t)) { const N = new Float32Array(A.getCount() * 2); for (let i = 0; i < A.getCount(); i++) { A.getElement(i, v); const x = cl(v[0]) * o.W, y = cl(v[1]) * o.H, j = Math.min(o.q - 1, Math.floor(y / CELL)) * o.n + Math.min(o.n - 1, Math.floor(x / CELL)); if (o.up[j] < 0) continue; const r = o.box.get(find(o, j)); N[i * 2] = (x - r.sx + r.x) / width; N[i * 2 + 1] = (y - r.sy + r.y) / H; } k.set(t, doc.createAccessor().setBuffer(buf).setType('VEC2').setArray(N)); } p.setAttribute('TEXCOORD_0', k.get(t)); }
  let a = 255; for (let i = 3; i < px.length; i += 4) if (px[i] < a) a = px[i]; const s = sharp(px, { raw: { width, height: H, channels: 4 } }), sheet = doc.createTexture(name).setImage(new Uint8Array(a > 250 ? await s.removeAlpha().jpeg({ quality: 97, chromaSubsampling: '4:4:4' }).toBuffer() : await s.png({ compressionLevel: 5 }).toBuffer())).setMimeType(a > 250 ? 'image/jpeg' : 'image/png');
  // materials: same settings = one material
  const K = new Map(); for (const [p, t] of prims) { const m = p.getMaterial(); if (m.getBaseColorTexture() !== t && m.getBaseColorTexture() !== sheet) continue; let w = m; if (m.getAlphaMode() !== 'BLEND' && merge.test(m.getName())) { const key = [m.getDoubleSided(), m.getMetallicFactor(), m.getBaseColorFactor().map((c) => c.toFixed(2))].join(); if (!K.has(key)) K.set(key, doc.createMaterial(`${name}${m.getDoubleSided() ? '_ds' : ''}`).setDoubleSided(m.getDoubleSided()).setMetallicFactor(m.getMetallicFactor()).setRoughnessFactor(m.getRoughnessFactor()).setBaseColorFactor(m.getBaseColorFactor()).setAlphaMode(a > 250 ? 'OPAQUE' : 'MASK').setAlphaCutoff(m.getAlphaMode() === 'MASK' ? m.getAlphaCutoff() : 0.4).setBaseColorTexture(sheet)); w = K.get(key); p.setMaterial(w); if (!p.getAttribute('COLOR_0')) { const n = p.getAttribute('POSITION').getCount(); p.setAttribute('COLOR_0', doc.createAccessor().setBuffer(buf).setType('VEC4').setArray(new Float32Array(n * 4).fill(1))); } } else m.setBaseColorTexture(sheet); }
  console.log(`${name}: ${T.size} pictures, ${all.length} patches -> ${width} x ${H}, ${K.size} materials${out ? `, ${out} corners outside their picture` : ''}`); return sheet;
}
