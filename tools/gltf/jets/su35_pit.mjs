// Office of the Su-35S: Su-27SK tub (FlightGear) in the blue-grey of the real one, black stick and throttles, less triangles in the
// fixed parts, new instrument panel (su35_front.mjs). Called by pack_jetpit.mjs through su35.mjs.
import { MeshoptSimplifier } from 'meshoptimizer';
import { shade } from './parts.mjs';
import { write } from './su35_kit.mjs';
import { build } from './su35_front.mjs';
import { repack } from './su35_atlas.mjs';
import { trim } from './su35_trim.mjs';

// all blues of the pictures (teal and violet ones) become one blue-grey; the alpha channel stays
export async function oneBlue(doc, sharp, { size = 0, rgb = [88, 112, 124], gain = 0.96 } = {}) {
  const l0 = 0.3 * rgb[0] + 0.55 * rgb[1] + 0.15 * rgb[2]; for (const t of doc.getRoot().listTextures()) {
    if (/su35|PPM/.test(t.getName())) continue; const cloth = /Fabric/.test(t.getName()); let im = sharp(t.getImage()).ensureAlpha(); const sz = t.getSize() || [0, 0]; if (size && Math.max(...sz) > size) im = im.resize(size, size, { fit: 'inside' }); const { data, info } = await im.raw().toBuffer({ resolveWithObject: true }), n = info.width * info.height; let a = 255;
    for (let i = 0; i < n * 4; i += 4) { const r = data[i], g = data[i + 1], b = data[i + 2]; if (data[i + 3] < a) a = data[i + 3]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (cloth) { const l = (r + g + b) / 3; data[i] = l * 1.05 + 5; data[i + 1] = l * 1.05 + 7; data[i + 2] = l * 1.0 + 4; continue; } if (r === mx || d < mx * 0.07 || d > mx * 0.62 || mx < 26) continue; const h = b === mx ? 240 - (60 * (g - r)) / d : 120 + (60 * (b - r)) / d; if (h < 158 || h > 246) continue; const l = ((0.3 * r + 0.55 * g + 0.15 * b) / l0) * gain, k = Math.min(1, Math.min(h - 158, 246 - h) / 6), m = 1 - k; data[i] = r * m + rgb[0] * l * k; data[i + 1] = g * m + rgb[1] * l * k; data[i + 2] = b * m + rgb[2] * l * k; }
    const o = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }); t.setImage(new Uint8Array(a > 250 ? await o.removeAlpha().jpeg({ quality: 96, chromaSubsampling: '4:4:4' }).toBuffer() : await o.png({ compressionLevel: 4 }).toBuffer())).setMimeType(a > 250 ? 'image/jpeg' : 'image/png');
  }
}
// the Su-27SK tints many parts by vertex colours (violet consoles, green seat): blue tints become plain grey, the seat dark olive
export function plain(doc) {
  const v = []; let n = 0; for (const me of doc.getRoot().listMeshes()) for (const p of me.listPrimitives()) { const C = p.getAttribute('COLOR_0'), panel = /atlas[013]a/.test(p.getMaterial()?.getName() || ''); if (!C) continue; const A = new Float32Array(C.getCount() * 4); let hit = 0; for (let i = 0; i < C.getCount(); i++) { C.getElement(i, v); let [r, g, b, a = 1] = v; const l = 0.3 * r + 0.55 * g + 0.15 * b; if (b > Math.max(r, g) * 1.12 && b > 0.05) { r = g = b = panel ? Math.max(0.62, Math.min(1, l * 2)) : l * 1.15; hit = 1; } else if (g > r && g < 0.6 && r > g * 0.7 && b < g * 0.5) { const k = g / 0.45; r = 0.55 * k; g = 0.45 * k; b = 0.34 * k; hit = 1; } A.set([r, g, b, a], i * 4); } if (hit) { n++; p.setAttribute('COLOR_0', doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC4').setArray(A)); } } console.log('vertex colours made plain:', n, 'meshes');
}
// fixed parts: less triangles, error in metres
export async function thin(doc, err, re = /^static/) {
  await MeshoptSimplifier.ready; const R = doc.getRoot(); let a = 0, b = 0; for (const n of R.listNodes()) { if (!n.getMesh() || !re.test(n.getName())) continue; for (const p of n.getMesh().listPrimitives()) {
    const P = p.getAttribute('POSITION').getArray(), I0 = p.getIndices().getArray(); if (I0.length < 600) { a += I0.length / 3; b += I0.length / 3; continue; } const pos = P instanceof Float32Array ? P : new Float32Array(P), [I] = MeshoptSimplifier.simplify(new Uint32Array(I0), pos, 3, 0, err, ['ErrorAbsolute', 'Prune']); a += I0.length / 3; b += I.length / 3; p.setIndices(doc.createAccessor().setBuffer(R.listBuffers()[0]).setType('SCALAR').setArray(new Uint32Array(I)));
  } } console.log(`fixed parts: ${a} -> ${b} triangles`);
}
export const OUT = /^panel\|(Panel\.Cap\.(left|right)|Panel\.wcs|Panel\.Main\.extrusion)$|^acs-panel\|/;
export async function pit(doc, { sharp, size = 0, skip = '' }) {
  const R = doc.getRoot(); for (const n of R.listNodes()) { const e = n.getExtras(); if (e?.obj && OUT.test(`${e.inst}|${e.obj}`)) n.dispose(); }
  if (!/blue/.test(skip)) await oneBlue(doc, sharp, { size });
  for (const m of R.listMaterials()) if (m.getName() === '00-Generic-Bckgnd') m.setBaseColorFactor([0.095, 0.155, 0.182, 1]);
  plain(doc); shade(doc, /^Stick\|/, [0.19, 0.19, 0.2]); shade(doc, /^Throttle-blocks\|/, [0.3, 0.3, 0.31]); if (!/thin/.test(skip)) await thin(doc, 0.0003);
  if (!/trim/.test(skip)) await trim(doc, sharp);
  if (!/pack/.test(skip)) await repack(doc, sharp, { tex: /^(atlas[0-3]a?|SDU-10-panel-tex|AC-panel-UV|Comms2)/, name: 'atlas' });
  await write(doc, build(), sharp);
}
