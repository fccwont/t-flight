// The other aircraft of the Blue Angels: the number on the fins of the paint is drawn anew, in the letters of the 5 that is there. Name of the pilot and serial belong
// to number 5 and are taken off.      node tools/gltf/jets/f18_numbers.mjs [trial folder]      -> assets/skins/f18/n<1 2 3 4 6>_<1 2 3>.webp (sim/f22/skins.js)
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { BA, PAINT, tint } from './f18.mjs';
const sharp = createRequire(path.resolve('tools/gltf/x.js'))('sharp'), OUT = process.argv[2] || 'assets/skins/f18', Y = [238, 179, 50], B = [23, 58, 103];
const read = async (n) => { const { data, info } = await sharp(`${BA}${n}.jpg`).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { d: Float32Array.from(data), w: info.width, h: info.height }; };
// yellow in this box becomes blue; what is drawn over it (lines of the plates, shades) stays. lean: the box follows a slanted line, points down per point to the right
const clean = (p, [x0, y0, x1, y1, lean = 0]) => { for (let x = x0; x < x1; x++) for (let y = Math.round(y0 + (x - x0) * lean), e = y + y1 - y0; y < e; y++) { const i = (y * p.w + x) * 3, f = Math.max(0, Math.min(1, (p.d[i] - p.d[i + 2] + 80) / 268)); if (f > 0.12) for (let k = 0; k < 3; k++) p.d[i + k] -= f * (Y[k] - B[k]); } };
const save = async (p, to) => { const t = path.join(process.env.TEMP || '.', `f18n_${process.pid}.png`); await sharp(Buffer.from(Uint8ClampedArray.from(p.d)), { raw: { width: p.w, height: p.h, channels: 3 } }).png().toFile(t); await (await tint(sharp, t)).webp({ quality: 92, effort: 5, smartSubsample: true }).toFile(to); fs.unlinkSync(t); };
// strokes in the box of a digit, 49 x 76.5 points: [x0, y0, x1, y1]
const top = [0, 0, 49, 12], mid = [0, 32.5, 49, 44], low = [0, 64, 49, 76.5], L = (a, b) => [0, a, 11.5, b], R = (a, b) => [37.5, a, 49, b];
const DIGIT = { 1: [[19, 0, 30.5, 76.5]], 2: [top, L(0, 19), R(0, 44), mid, L(32.5, 76.5), low], 3: [top, L(0, 19), R(0, 76.5), [12, 32.5, 49, 44], L(57.5, 76.5), low], 4: [L(0, 44), mid, R(0, 76.5)], 5: [top, L(0, 44), mid, R(32.5, 76.5), L(57.5, 76.5), low], 6: [top, R(0, 19), L(0, 76.5), mid, R(32.5, 76.5), low] };
const SIDE = [{ x: 332.4, lean: -0.3, box: [300, 94, 392, 180] }, { x: 642.6, lean: 0.257, box: [636, 94, 720, 180] }];
fs.mkdirSync(OUT, { recursive: true });
for (const n of [1, 2, 3, 4, 6]) {
  const fin = await read('rudder'); for (const s of SIDE) clean(fin, s.box);
  const q = (s, x, y) => `${(s.x + x + s.lean * y).toFixed(2)},${(98.5 + y).toFixed(2)}`, svg = SIDE.flatMap((s) => DIGIT[n].map(([a, b, c, d]) => `<polygon points="${q(s, a, b)} ${q(s, c, b)} ${q(s, c, d)} ${q(s, a, d)}" fill="#fff"/>`)).join('');
  const m = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${fin.w}" height="${fin.h}"><rect width="100%" height="100%" fill="#000"/>${svg}</svg>`)).greyscale().raw().toBuffer();
  for (let i = 0; i < m.length; i++) if (m[i]) for (let k = 0; k < 3; k++) fin.d[i * 3 + k] += (m[i] / 255) * (Y[k] - B[k]);
  const hull = await read('fuselage'); for (const b of [[1370, 547, 1500, 580, 0.09], [553, 897, 682, 924, -0.09], [1050, 1285, 1145, 1320], [1768, 1508, 1862, 1543]]) clean(hull, b);
  await save(hull, `${OUT}/n${n}_1.webp`); await save(await read('wing-stab'), `${OUT}/n${n}_2.webp`); await save(fin, `${OUT}/n${n}_3.webp`);
}
console.log(fs.readdirSync(OUT).map((f) => `${f} ${(fs.statSync(`${OUT}/${f}`).size / 1024).toFixed(0)} KB`).join(', '), PAINT.join());
