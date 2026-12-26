// Parts shared by the cockpit configs of the fighters (tools/gltf/pack_jetpit.mjs, key pit.edit)
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';

const sub = (a, b) => a.map((v, i) => v - b[i]);

// mesh nodes of another glb, simplified, turned (degrees around x), scaled and moved, as one static node. tex { map, nrm } png files
export async function borrow(doc, sharp, { from, nodes, name, tex = {}, size = 2048, at = [0, 0, 0], rx = 0, scale = 1, tol = 0.0004, tris = 0, rough = 0.8, nrmScale = 1, drop = null, sat = 1, gain = 1 }) {
  await MeshoptSimplifier.ready; const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(from), buf = doc.getRoot().listBuffers()[0], P = [], N = [], U = [], I = [], c = Math.cos((rx * Math.PI) / 180), s = Math.sin((rx * Math.PI) / 180), T = (p, w) => [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c].map((v, k) => (w ? v * scale + at[k] : v));
  for (const n of src.getRoot().listNodes()) {
    if (!nodes.test(n.getName()) || !n.getMesh()) continue; for (const p of n.getMesh().listPrimitives()) {
      const a = p.getAttribute('POSITION'), b = p.getAttribute('NORMAL'), u = p.getAttribute('TEXCOORD_0'), x = p.getIndices(), o = P.length / 3, v = []; for (let i = 0; i < a.getCount(); i++) { P.push(...T(a.getElement(i, v), true)); N.push(...T(b.getElement(i, v), false)); U.push(...(u ? u.getElement(i, [0, 0]) : [0, 0])); }
      for (let i = 0; i < x.getCount(); i += 3) { const t = [0, 1, 2].map((k) => x.getScalar(i + k) + o); if (drop?.(t.map((k) => P.slice(k * 3, k * 3 + 3)))) continue; I.push(...t); }
    }
  }
  const nv = P.length / 3, A = new Float32Array(nv * 5); for (let i = 0; i < nv; i++) A.set([N[i * 3], N[i * 3 + 1], N[i * 3 + 2], U[i * 2], U[i * 2 + 1]], i * 5); const F = new Float32Array(P), was = I.length / 3;
  const [K] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(I), F, 3, A, 5, [0.002, 0.002, 0.002, 0.08, 0.08], null, tris * 3, tol, ['ErrorAbsolute']), [map, cnt] = MeshoptSimplifier.compactMesh(K), Q = { P: new Float32Array(cnt * 3), N: new Float32Array(cnt * 3), U: new Float32Array(cnt * 2) };
  for (let i = 0; i < nv; i++) { const j = map[i]; if (j === 0xffffffff) continue; Q.P.set(F.subarray(i * 3, i * 3 + 3), j * 3); Q.N.set(N.slice(i * 3, i * 3 + 3), j * 3); Q.U.set(U.slice(i * 2, i * 2 + 2), j * 2); }
  const mat = doc.createMaterial(name).setRoughnessFactor(rough).setMetallicFactor(0).setDoubleSided(false), acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a);
  if (tex.map) mat.setBaseColorTexture(doc.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(await sharp(tex.map).removeAlpha().modulate({ saturation: sat, brightness: gain }).resize(size, size, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 92 }).toBuffer())));
  if (tex.nrm) mat.setNormalScale(nrmScale).setNormalTexture(doc.createTexture(name + '_nrm').setMimeType('image/webp').setImage(new Uint8Array(await normal(sharp, tex.nrm, size / 2))));
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(K, 'SCALAR')).setAttribute('POSITION', acc(Q.P, 'VEC3')).setAttribute('NORMAL', acc(Q.N, 'VEC3')).setAttribute('TEXCOORD_0', acc(Q.U, 'VEC2')))); doc.getRoot().listScenes()[0].addChild(node);
  console.log(`${name}: ${was} -> ${K.length / 3} triangles`); return node;
}
// parts of another glb without its pictures: every object gets a plain colour (paint: [[/name/, [r, g, b] linear]]), all of it becomes one moving
// part with the animation records of the object `like` ("inst|object"), which it replaces. fit(p) -> point in our frame (rigid), keep(p) -> bool
export async function graft(doc, { from, paint, name, like, drop = null, fit = (p) => p, turn = (n) => n, keep = null, rough = 0.5, metal = 0 }) {
  const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(from), buf = doc.getRoot().listBuffers()[0], P = [], N = [], C = [], I = [], anim = doc.getRoot().listNodes().find((n) => n.getName() === 'animated');
  for (const n of src.getRoot().listNodes()) {
    if (!n.getMesh()) continue; const c = paint.find(([re]) => re.test(n.getName())); if (!c) continue;
    for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'), b = p.getAttribute('NORMAL'), x = p.getIndices(), o = P.length / 3, v = [], W = n.getWorldMatrix(), raw = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); const q = [0, 1, 2].map((k) => W[k] * v[0] + W[4 + k] * v[1] + W[8 + k] * v[2] + W[12 + k]); raw.push(q); P.push(...fit(q)); N.push(...turn(b.getElement(i, v).slice())); C.push(...c[1], 1); } for (let i = 0; i < x.getCount(); i += 3) { const t = [0, 1, 2].map((k) => x.getScalar(i + k)); if (keep && !t.some((k) => keep(raw[k]))) continue; I.push(...t.map((k) => k + o)); } }
  }
  const L = anim.listChildren().filter((n) => { const e = n.getExtras(); return `${e.inst}|${e.obj}` === like; }), ref = L[0]; if (!ref) throw new Error('graft: no part ' + like); const e = ref.getExtras(); for (const n of anim.listChildren()) { const k = n.getExtras(); if (`${k.inst}|${k.obj}` === like || drop?.test(`${k.inst}|${k.obj}`)) n.dispose(); }
  const acc = (a, t) => doc.createAccessor().setBuffer(buf).setType(t).setArray(a), mat = doc.createMaterial(name).setRoughnessFactor(rough).setMetallicFactor(metal).setDoubleSided(false);
  const node = doc.createNode(`${e.inst}|${name}`).setExtras({ ...e, obj: name }).setMesh(doc.createMesh(name).addPrimitive(doc.createPrimitive().setMaterial(mat).setIndices(acc(new Uint32Array(I), 'SCALAR')).setAttribute('POSITION', acc(new Float32Array(P), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(N), 'VEC3')).setAttribute('COLOR_0', acc(new Float32Array(C), 'VEC4')))); anim.addChild(node);
  console.log(`${name}: ${I.length / 3} triangles instead of ${like}`); return node;
}
// objects kept apart (--separate) get a colour on top of their picture
export function shade(doc, re, rgb) { for (const n of doc.getRoot().listNodes()) { if (!re.test(n.getName()) || !n.getMesh()) continue; for (const p of n.getMesh().listPrimitives()) { const k = p.getAttribute('POSITION').getCount(), a = new Float32Array(k * 4); for (let i = 0; i < k; i++) a.set([...rgb, 1], i * 4); p.setAttribute('COLOR_0', doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC4').setArray(a)); } } }
// DXT5 normal map (x in the fourth channel, y in green) or ordinary one -> ordinary rgb
async function normal(sharp, f, size) {
  const { data, info } = await sharp(f).ensureAlpha().resize(size, size, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true }), n = info.width * info.height, o = Buffer.alloc(n * 3); let lo = 255, hi = 0; for (let i = 0; i < n; i += 97) { lo = Math.min(lo, data[i * 4 + 3]); hi = Math.max(hi, data[i * 4 + 3]); } const dx5 = hi - lo > 6;
  for (let i = 0; i < n; i++) { const x = (dx5 ? data[i * 4 + 3] : data[i * 4]) / 127.5 - 1, y = data[i * 4 + 1] / 127.5 - 1, z = Math.sqrt(Math.max(0, 1 - x * x - y * y)); o[i * 3] = (x + 1) * 127.5; o[i * 3 + 1] = (y + 1) * 127.5; o[i * 3 + 2] = (z + 1) * 127.5; }
  return sharp(o, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 92 }).toBuffer();
}
// a picture of the model pixel by pixel: fn(r, g, b, u, v) -> [r, g, b] (0..255; u, v 0..1 from the top left)
export async function recolor(doc, sharp, re, fn) {
  for (const t of doc.getRoot().listTextures()) { if (!re.test(t.getName())) continue; const { data, info } = await sharp(t.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true }), n = info.width * info.height; for (let i = 0; i < n; i++) { const r = fn(data[i * 3], data[i * 3 + 1], data[i * 3 + 2], (i % info.width) / info.width, Math.floor(i / info.width) / info.height); if (r) { data[i * 3] = r[0]; data[i * 3 + 1] = r[1]; data[i * 3 + 2] = r[2]; } } t.setImage(new Uint8Array(await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).jpeg({ quality: 97, chromaSubsampling: '4:4:4' }).toBuffer())).setMimeType('image/jpeg'); }
}
// blue paint a little greyer: hue 195..230 deg, more than 12 % saturation
export const greyBlue = (k) => (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (b !== mx || mx - mn < mx * 0.12 || mx < 30) return null; const h = 240 - (60 * (g - r)) / (mx - mn); if (h < 193 || h > 236) return null; const l = 0.3 * r + 0.55 * g + 0.15 * b; return [l + (r - l) * k, l + (g - l) * k, l + (b - l) * k]; };
void sub; void fs;
