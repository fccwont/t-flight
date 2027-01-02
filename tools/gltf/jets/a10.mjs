// A-10A Thunderbolt II "Warthog": FlightGear A-10 (github.com/l0k1/A-10), GPL-2.0. Load of a close support flight: two heat seeking
// missiles on the right outer station, a jamming pod on the left one, four triple racks with bombs under the inner wing.
// Models/A-10-outside.xml and A-10-inside.xml (with A10-outside.ac, A10-inside.ac): the source's A-10-model.xml cut in two by
// _dbg/a10/entry.py; the frames of the canopy as the pilot sees them belong to the cockpit.
import fs from 'node:fs';
const LOAD = { 0: ['AN/ALQ-131', 1, '1 x AN/ALQ-131'], 2: ['MK-82', 3, '3 x MK-82'], 3: ['MK-82', 3, '3 x MK-82'], 7: ['MK-82', 3, '3 x MK-82'], 8: ['MK-82', 3, '3 x MK-82'], 10: ['AIM-9M', 2, '2 x AIM-9M'] };
const FIX = { 'sim/variant-id': 1, 'A-10/done': 0, 'sim/rendering/rembrandt/enabled': 0 };
const AUTHORS = 'Lee Elliott, Alexis Bory, David Bastien, Pinto (l0k1), Rudolf, JMaverick16, Zorka, SammySkycrafts and contributors';
export const LETTERED = /^(atlas0|atlas1a|atlas2|A-10-armament-panel|A-10-nav-mode-selector|A-10-emer-brake|A-10-throttle|A-10-hud-panel-buttons|emerg-flcs|A-10-fuel-aar|fake-panel)(\.png)?$/;
// 255 = none .. 128 = letter: bright, without a colour, thin (what a square of 19 points fits into is no stroke), in a dark neighbourhood
export async function letters(sharp, image, not, thick) { // (thick: half width in points of what is a patch and no letter)
  const { data: d, info: { width: w, height: h } } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), N = w * h, r = thick || Math.max(4, Math.round((9 * w) / 4096)), R = Math.max(12, Math.round((40 * w) / 4096));
  const L = new Float32Array(N), B = new Float32Array(N), A = new Float32Array(N); for (let i = 0; i < N; i++) { const a = d[i * 4], b = d[i * 4 + 1], c = d[i * 4 + 2], m = Math.max(a, b, c); L[i] = (0.3 * a + 0.59 * b + 0.11 * c) / 255; B[i] = m > 105 && m - Math.min(a, b, c) < 0.3 * m ? 1 : 0; A[i] = m > 105 ? 1 : 0; }
  // mean over a square, line by line and then column by column
  const mean = (s, q) => { const o = new Float32Array(N), t = new Float32Array(N), k = 2 * q + 1; for (let y = 0; y < h; y++) { let v = 0; for (let x = -q; x < w; x++) { if (x + q < w) v += s[y * w + x + q]; if (x - q - 1 >= 0) v -= s[y * w + x - q - 1]; if (x >= 0) t[y * w + x] = v / k; } } for (let x = 0; x < w; x++) { let v = 0; for (let y = -q; y < h; y++) { if (y + q < h) v += t[(y + q) * w + x]; if (y - q - 1 >= 0) v -= t[(y - q - 1) * w + x]; if (y >= 0) o[y * w + x] = v / k; } } return o; };
  const full = mean(A, r), big = mean(full.map((v) => (v > 0.999 ? 1 : 0)), r), ground = mean(L, R), o = Buffer.from(d); let n = 0;
  for (let i = 0; i < N; i++) { const k = big[i] > 1e-4 || !d[i * 4 + 3] ? 0 : Math.min(1, Math.max(0, (L[i] - 0.3) / 0.25)) * Math.min(1, Math.max(0, (0.42 - ground[i]) / 0.1)) * (B[i] ? 1 : 0.12); if (k > 0.05) n++; if (A[i] && d[i * 4 + 1] > 0.6 * d[i * 4] && d[i * 4 + 2] < 0.4 * d[i * 4] && d[i * 4 + 1] < 1.05 * d[i * 4]) for (let q = 0; q < 3; q++) o[i * 4 + q] = Math.round(d[i * 4 + q] * 0.74); /* safety yellow, not neon */ if (d[i * 4 + 3]) o[i * 4 + 3] = d[i * 4 + 3] < 128 ? d[i * 4 + 3] : Math.round(255 - 127 * k); }
  if (not) for (let y = Math.floor(not[1] * h); y < not[3] * h; y++) for (let x = Math.floor(not[0] * w); x < not[2] * w; x++) o[(y * w + x) * 4 + 3] = d[(y * w + x) * 4 + 3];
  console.log('letters', w, h, `${((n / N) * 100).toFixed(2)} %`); return new Uint8Array(await sharp(o, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer());
}
export default {
  src: '_dbg/a10/src', acdir: 'A-10', entry: 'Models/A-10-outside.xml', args: ['--noatlas', '^A-10-000'],
  drop: /-light-on$|\|(MK-82_Wiring|seeker|ejection-safety-lever|handle)$/,
  fixed: { ...FIX, 'systems/electrical/outputs/landing-light': 0, 'systems/electrical/outputs/taxi-light': 0, 'sim/current-view/internal': 0, 'sim/current-view/view-number': 1, 'sim/current-view/name': 'Chase View',
    ...Object.fromEntries(Array.from({ length: 11 }, (_, i) => i).flatMap((i) => { const [t, n, s] = LOAD[i] || ['none', 0, 'Empty'], p = `payload/armament/station/id-${i}-`; return [[p + 'type', t], [p + 'count', n], [p + 'set', s]]; })) },
  paint: /^A-10-000/, paintMax: 2048, texMax: 1024,
  // the paint of the 74th Fighter Squadron 'Flying Tigers' in its large size instead of the plain one of the model file
  async edit(doc) { for (const t of doc.getRoot().listTextures()) { const f = { 'A-10-000.png': 'FTLarge.png', 'A-10-000B.png': 'FT-detailLarge.png' }[t.getName()]; if (f) t.setImage(new Uint8Array(fs.readFileSync(`_dbg/a10/src/Models/Liveries/Liveries2048/${f}`))).setMimeType('image/png'); } },
  pit: {
    title: `A-10A Thunderbolt II cockpit: FlightGear A-10 by ${AUTHORS}`,
    license: 'GPL-2.0, https://github.com/l0k1/A-10',
    entry: 'Models/A-10-inside.xml', args: ['--noatlas', '^(cpt-floor|A-10-isolant)', '--bigtex', '.', '--separate', '\\|(canvas_disp|ld-gear-handle|master-caution.*)$'],
    drop: /^pilot\|(?!seat|handle|ejection)|\|CPT-video/,
    fixed: { ...FIX, 'sim/variant-id': 2, 'sim/current-view/internal': 1, 'sim/current-view/view-number': 0, 'sim/current-view/name': 'Cockpit View' },
    clear: /^hud_canvas$/,
    eyes: [[0, 1.5, 3.2], [0, 1.4, 2.95], [0, 1.2, 3.1]],
    // the lettering is lit from behind at night: white strokes on a dark ground are marked in the alpha of the pictures (fgrig.js, glowMask)
    // lamps with a colour of their own (gear, warnings) shine in the colours of their picture, as in FlightGear, not white
    async finish(doc, { sharp }) { for (const m of doc.getRoot().listMaterials()) if (Math.max(...m.getEmissiveFactor()) > 0 && m.getBaseColorTexture() && !m.getEmissiveTexture()) { m.setEmissiveTexture(m.getBaseColorTexture()); m.getEmissiveTextureInfo()?.copy(m.getBaseColorTextureInfo()); } for (const t of doc.getRoot().listTextures()) if (LETTERED.test(t.getName())) t.setImage(await letters(sharp, t.getImage(), t.getName() === 'atlas0' ? [0.981, 0, 1, 0.035] : null)).setMimeType('image/png'); }, // (the ribs of the pedals are no letters)
  },
  title: `A-10A Thunderbolt II (outside model): FlightGear A-10 by ${AUTHORS}`,
  license: 'GPL-2.0, https://github.com/l0k1/A-10',
};
