// F-16C Block 50 Fighting Falcon: FlightGear F-16 (github.com/NikolaiVChr/f16), GPL-2.0. Models/F-16-outside.xml is the source's
// F-16.xml without its cockpit (_dbg/f16/entry.py); in Main/cockpit.xml the stick and the threat panel of other versions are left
// out (_dbg/f16/pitxml.py).
import fs from 'node:fs';
import { letters } from './a10.mjs';
const LETTERED = /^(atlas0|atlas1a|instruments|panels-|blck50|throttle|floor)/;
const LOAD = { 0: ['AIM-120', 1, '1 x AIM-120'], 1: ['AIM-120', 1, '1 x AIM-120'], 2: ['AIM-9X', 1, '1 x AIM-9X'], 3: ['MK-82', 3, '3 x MK-82'], 4: ['Center 300 Gal Tank', 1, 'Center 300 Gal Tank'], 5: ['MK-82', 3, '3 x MK-82'], 6: ['AIM-9X', 1, '1 x AIM-9X'], 7: ['AIM-120', 1, '1 x AIM-120'], 8: ['AIM-120', 1, '1 x AIM-120'], 10: ['AN/AAQ-33 Sniper ATP', 1, 'AN/AAQ-33 Sniper ATP'] };
const AUTHORS = 'Erik Hofman, Nikolai V. Chr., J Maverick 16, Richard Harrison, Josh Davidson, Jonathan Redpath, Martien Van Der Plas, Gary Brown, Enrico Castaldi, Adam Barszczak and contributors';
// Knobs with a white face are no lamps: where a good part of a small one would shine at night, nothing of it does (hands and drums stay lit).
async function unlit(R, t, sharp, image) {
  const { data: d, info: { width: w, height: h } } = await sharp(image).raw().toBuffer({ resolveWithObject: true }), names = []; const at = (u, v) => ((Math.min(h - 1, Math.max(0, Math.floor((v - Math.floor(v)) * h))) * w + Math.min(w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * w)))) * 4 + 3);
  for (const n of R.listNodes()) for (const p of n.getMesh()?.listPrimitives() || []) {
    if (p.getMaterial()?.getBaseColorTexture() !== t || /needle|hand|drum|disk|flag/i.test(n.getName())) continue; const uv = p.getAttribute('TEXCOORD_0'), P = p.getAttribute('POSITION'), I = p.getIndices(), T = []; let all = 0, lit = 0;
    for (let i = 0; i + 2 < I.getCount(); i += 3) {
      const k = [0, 1, 2].map((q) => I.getScalar(i + q)), [a, b, c] = k.map((q) => uv.getElement(q, [])), [A, B, C] = k.map((q) => P.getElement(q, [])), x = B.map((v, q) => v - A[q]), y = C.map((v, q) => v - A[q]), area = Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]) / 2; let on = 0;
      for (const [e, f] of [[1 / 3, 1 / 3], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8], [0.45, 0.1], [0.1, 0.45], [0.45, 0.45]]) { const q = d[at(a[0] + (b[0] - a[0]) * e + (c[0] - a[0]) * f, a[1] + (b[1] - a[1]) * e + (c[1] - a[1]) * f)]; if (q >= 128 && q < 215) on++; } all += area; lit += (area * on) / 7; T.push([a, b, c]);
    }
    if (!(lit > all * 0.18) || all > 0.006) continue; names.push(`${n.getName().split('|').pop()} ${Math.round((lit / all) * 100)}%`);
    for (const q of T) { const x0 = Math.floor(Math.min(...q.map((v) => v[0])) * w) - 1, x1 = Math.ceil(Math.max(...q.map((v) => v[0])) * w) + 1, y0 = Math.floor(Math.min(...q.map((v) => v[1])) * h) - 1, y1 = Math.ceil(Math.max(...q.map((v) => v[1])) * h) + 1; if (x1 - x0 > w / 3 || y1 - y0 > h / 3) continue; for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) { const z = (y * w + x) * 4 + 3; if (d[z] >= 128) d[z] = 255; } }
  }
  if (names.length) console.log('no lamps:', t.getName(), names.join(', ')); return new Uint8Array(await sharp(d, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer());
}

export default {
  src: '_dbg/f16/src', acdir: 'f16', entry: 'Models/F-16-outside.xml', args: ['--noatlas', '^(f16|standard\\.logos|nozzle|patch)'],
  drop: /^Pilot_ext\|(springFast|Torus|mount|paper)|\|(Poly\.001|Box|machCone|InternalFlame|ExternalFlame|AB_Flame(PW|GE)|Rect|(Fuselage|Vstab|Wing)[Ll]ogo\w*|VstabBand\w*)$/, // (empty places for lettering)
  fixed: { 'sim/variant-id': 5, 'sim/multiplay/generic/int[10]': 0, 'sim/rendering/rembrandt/enabled': 0, 'sim/current-view/internal': 0, 'sim/current-view/view-number': 1, 'sim/current-view/name': 'Chase View', 'f16/ejected': 0, 'sim/model/f16/cft': 0, 'sim/model/f16/link16': 1, 'sim/multiplay/generic/bool[36]': 0,
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => i).flatMap((i) => { const [t, n, s] = LOAD[i] || ['Empty', 0, 'Empty'], p = `payload/armament/station/id-${i}-`; return [[p + 'type', t], [p + 'count', n], [p + 'set', s]]; })) },
  paint: /^f16/, paintMax: 2048, texMax: 1024,
  // paint of the model: 191. Filo, 9. Ana Jet Ussu, Balikesir (94-0083), with the Turkish rescue signs and patches
  edit(doc) { const L = '_dbg/f16/src/Models/Liveries/Block50/', P = { 'f16.png': '../../../../default', 'f16trans.png': 'turkish.logos', 'patch.default.png': 'patch.turkey' }; for (const t of doc.getRoot().listTextures()) { const f = P[t.getName()]; if (f) t.setImage(fs.readFileSync(L + f + '.png')).setMimeType('image/png'); }
    // the nozzle is modelled somewhere else and pushed into place by fixed animations (the scaling is not one of ours): done here for good
    const K = 0.82, done = new Set(), at = (q, k = 1) => [(q[0] - 1.4827) * K * k, (q[1] + 1.25336) * K * k, q[2] - 7.74];
    for (const n of doc.getRoot().listNodes()) {
      const e = n.getExtras(); if (e.inst !== 'GE_nozzle') continue; const k = e.obj === 'InNozzleR' ? 1.04 : e.obj === 'InNozzleROpen' ? 1.1 : 1;
      for (const m of n.getMesh().listPrimitives()) { const P = m.getAttribute('POSITION'), v = []; if (done.has(P)) continue; done.add(P); for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); P.setElement(i, at(v, k)); } }
      n.setExtras({ ...e, fg: e.fg.filter((a) => a.t !== 'translate').map((a) => (a.t === 'rotate' ? { ...a, c: at(a.c) } : a)) });
    }
    const R = doc.getRoot(), buf = R.listBuffers()[0], N = 28, pos = [], nor = [], idx = []; for (let i = 0; i <= N; i++) { const c = Math.cos((i * 2 * Math.PI) / N), d = Math.sin((i * 2 * Math.PI) / N); pos.push(c * 0.455, d * 0.455, 3.0, c * 0.485, d * 0.485, 4.68); nor.push(-c, -d, 0, -c, -d, 0); if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
    const acc = (t, A) => doc.createAccessor().setType(t).setArray(A).setBuffer(buf), mat = doc.createMaterial('tailpipe').setBaseColorFactor([0.045, 0.042, 0.04, 1]).setRoughnessFactor(0.9).setMetallicFactor(0).setDoubleSided(true);
    R.listNodes().find((n) => n.getName() === 'animated').addChild(doc.createNode('interior|TailPipe').setExtras({ inst: 'interior', obj: 'TailPipe', fg: [] }).setMesh(doc.createMesh('TailPipe').addPrimitive(doc.createPrimitive().setMaterial(mat).setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor))).setIndices(acc('SCALAR', new Uint16Array(idx))))));
  },
  pit: {
    title: `F-16C Block 50 cockpit: FlightGear F-16 by ${AUTHORS}`,
    license: 'GPL-2.0, https://github.com/NikolaiVChr/f16; altimeter from the FlightGear base data (fgdata), GPL-2.0',
    entry: 'Models/Cockpit/Main/cockpit.xml', args: ['--bigtex', '.'],
    fixed: { 'sim/variant-id': 5, 'f16/ejected': 0, 'sim/rendering/rembrandt/enabled': 0, 'sim/current-view/internal': 1, 'sim/current-view/view-number': 0, 'sim/current-view/name': 'Cockpit View', 'sim/multiplay/generic/int[9]': 0, 'f16/avionics/hud-basic': 0, 'f16/cockpit/kneeboard-left-visible': 0, 'f16/cockpit/kneeboard-right-visible': 0, 'sim/rendering/shaders/skydome': 1, 'sim/variant-engine': 0, 'tmp/nill': 0 }, // (skydome: the flood light of the source, done by lamps here)
    eyes: [[0, 0.86, -4.1], [0, 0.75, -4.3], [0, 0.6, -4.2]],
    // night lettering as in the A-10; warning lamps shine in the colours of their picture; the cushion of the seat is olive, not grass green
    async finish(doc, { sharp }) {
      const R = doc.getRoot(), dull = { saturation: 0.45, brightness: 0.8 }, olive = [0.95, 0.9, 0.62]; for (const m of R.listMaterials()) if (/^seat-cushion/.test(m.getName())) m.setBaseColorFactor([...olive, 1]);
      // (its lower part is a piece of the large picture)
      const seat = R.listNodes().find((n) => n.getName() === 'chair|seat-cushion')?.getMesh()?.listPrimitives()[0]; if (seat) {
        const uv = seat.getAttribute('TEXCOORD_0'), col = seat.getAttribute('COLOR_0'), t = seat.getMaterial().getBaseColorTexture(), a = [9, 9], b = [0, 0], e = [0, 0]; for (let i = 0; i < uv.getCount(); i++) { uv.getElement(i, e); for (const k of [0, 1]) { a[k] = Math.min(a[k], e[k]); b[k] = Math.max(b[k], e[k]); } }
        const all = Buffer.from(t.getImage()), { width: w, height: h } = await sharp(all).metadata(), box = { left: Math.floor(a[0] * w) - 2, top: Math.floor(a[1] * h) - 2, width: Math.ceil((b[0] - a[0]) * w) + 4, height: Math.ceil((b[1] - a[1]) * h) + 4 };
        const piece = await sharp(all).extract(box).png().toBuffer(); t.setImage(new Uint8Array(await sharp(all).composite([{ input: await sharp(piece).modulate(dull).png().toBuffer(), left: box.left, top: box.top, blend: 'over' }]).png().toBuffer())).setMimeType('image/png');
        for (let i = 0; i < col.getCount(); i++) { const q = col.getElement(i, []); [0, 1, 2].forEach((k) => (q[k] = olive[k])); col.setElement(i, q); }
      } for (const m of R.listMaterials()) if (Math.max(...m.getEmissiveFactor()) > 0 && m.getBaseColorTexture() && !m.getEmissiveTexture()) { m.setEmissiveTexture(m.getBaseColorTexture()); m.getEmissiveTextureInfo()?.copy(m.getBaseColorTextureInfo()); }
      // the scale of the airspeed indicator lies a millimetre behind its two discs, and its light was measured in their shadow: both get the light of the front disc
      const disc = (n) => R.listNodes().find((q) => q.getName() === n)?.getMesh()?.listPrimitives()[0], bright = disc('ASI|ASI_face')?.getAttribute('_LIT')?.getElement(0, []);
      for (const n of ['ASI|ASI_bkg2', 'ASI|ASI_mach-scale', 'altitude|bkg']) { const p = disc(n), a = p?.getAttribute('_LIT')?.clone(); if (!a || !bright) continue; for (let i = 0; i < a.getCount(); i++) a.setElement(i, bright); p.setAttribute('_LIT', a); }
      for (const t of R.listTextures()) { const n = t.getName(); if (LETTERED.test(n)) t.setImage(await unlit(R, t, sharp, await letters(sharp, t.getImage(), null, /^atlas1a/.test(n) ? 3 : 0))).setMimeType('image/png'); else if (/^seat-cushion/.test(n)) t.setImage(new Uint8Array(await sharp(t.getImage()).modulate(dull).png().toBuffer())).setMimeType('image/png'); }
    },
  },
  title: `F-16C Block 50 Fighting Falcon (outside model): FlightGear F-16 by ${AUTHORS}`,
  license: 'GPL-2.0, https://github.com/NikolaiVChr/f16',
};
