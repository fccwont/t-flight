// Real airline liveries (FlightGear community repaints, GPL-2.0) for the airliners whose exterior comes from the same
// FlightGear models: each livery = the skin textures that replace the glb's own ones by material name at runtime
// (sim/aircraft/liveries.js). Output: assets/liveries/<model>/<id>/<material>.jpg (+ assets/liveries/CREDITS.txt).
// Sizes follow what the converter put in the glb (same GPU memory / fps as the default skin).
//
// Sources (fetched to _dbg/liv/ or already in the FG checkouts under _dbg/):
//   a320 (github.com/legoboyvdlp/A320-family-liveries, GPL-2.0): Liveries/IAE/4k/THY-fuselage.png (TC-JUF),
//        Liveries/CFM/4k/PGT-fuselage.png + 2k/PGT-engine.png (TC-DCE); engine of THY = A320-family CFM56-white.png
//        (our glb has CFM56 nacelles, TC-JUF flies V2500s: the plain white cowl fits both looks)
//   b779 (github.com/franck-vmd/Boeing-777-Flightgear, GPL-2.0): Liveries-300ER "17 AIR Turkish" (AFR1/3/4/5Turkish,
//        AFR8storme) - same UV layout as Liveries-X9 - + the X9's own AFR1rac (fuselage plugs) with the Air France
//        titles painted out, and the X9's AFR6 without its "777X" titles
//   b737 (github.com/YV3399/737-800YV Models/Liveries-800, GPL-2.0): THY, TC-JHU, AJA, PGT, SXS, CAI, TC-TJJ
// Usage (repo root): node tools/gltf/pack_liveries.mjs [model...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const D = (p) => path.join(ROOT, '_dbg', p);
const OUT = path.join(ROOT, 'assets/liveries');

const JOBS = {
  a320: {
    thy: { 'Fuse-Main': [D('liv/a320/THY-fuselage.png'), 4096], 'engine-CFM56': [D('liv/a320/CFM56-white.png'), 2048] },
    pgt: { 'Fuse-Main': [D('liv/a320/PGT-fuselage.png'), 4096], 'engine-CFM56': [D('liv/a320/PGT-engine.png'), 2048] },
  },
  b779: {
    thy: {
      AFR1: [D('liv/777/AFR1Turkish.png'), 4096], AFR3: [D('liv/777/AFR3Turkish.png'), 2048], AFR4: [D('liv/777/AFR4Turkish.png'), 2048],
      AFR5: [D('liv/777/AFR5Turkish.png'), 2048], AFR8: [D('liv/777/300_AFR8storme.png'), 2048], AFR1rac: [D('liv/777/X9_AFR1rac.png'), 2048, 'notitles'],
      AFR6: [D('fg777/777-VMD/Models/Liveries-X9/AFR6.png'), 4096, 'no777x'], // X9 wing / tail-cone skin without the "777X" titles
    },
  },
  // b77f (FlightGear 777-200F Models/Liveries-F, GPL-2.0): default = Turkish Cargo (also baked into b77f.glb; packed
  // here for the cheap parked copies), FedEx, DHL (AeroLogic), Emirates SkyCargo, Boeing house colours
  b77f: Object.fromEntries([['default', 'Turkish', 'AFR8storme'], ['fedex', 'FEDEX', 'AFR8panda', 'AFR4blanc', 'AFR5panda'], ['dhl', 'DHL', 'AFR8LAT'],
    ['uae', 'emirates', 'AFR8emirates'], ['boeing', 'BOE', 'AFR8BOE']].map(([id, k, a8, a4, a5]) => {
    const F = (n) => D(`fg777/777-VMD/Models/Liveries-F/${n}.png`);
    return [id, { AFR1: [F('AFR1' + k), 4096], AFR3: [F('AFR3' + k), 2048], AFR4: [F(a4 || 'AFR4' + k), 2048], AFR5: [F(a5 || 'AFR5' + k), 2048], AFR8: [F(a8), 2048] }];
  })),
  b737: Object.fromEntries([['thy', 'THY'], ['thy-bvb', 'TC-JHU'], ['ajet', 'AJA'], ['pgt', 'PGT'], ['sxs', 'SXS'], ['cai', 'CAI'], ['cai-detur', 'TC-TJJ']]
    .map(([id, f]) => [id, { '737-800': [D(`fg737yv/Models/Liveries-800/${f}.png`), 2048] }])),
};

// X9 AFR1rac: the Air France title fragments (navy / red) -> white, grey panel lines kept
async function noTitles(img) {
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn > 40 || mx < 140) { data[i] = data[i + 1] = data[i + 2] = 250; }
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
}

// X9 AFR6: the grey "777X" titles (texels x 330-1210, y 3000-3460 of 4096) -> white
async function no777x(img) {
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const k = info.width / 4096;
  for (let y = Math.floor(3000 * k); y < 3460 * k; y++) for (let x = Math.floor(330 * k); x < 1210 * k; x++) {
    const i = (y * info.width + x) * 4;
    if (data[i] < 235) data[i] = data[i + 1] = data[i + 2] = 250;
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
}

let bytes = 0;
const ONLY = process.argv.slice(2); // optional: model names to pack (default all)
for (const [ac, livs] of Object.entries(JOBS)) {
  if (ONLY.length && !ONLY.includes(ac)) continue;
  for (const [id, mats] of Object.entries(livs)) {
    const dir = path.join(OUT, ac, id);
    fs.mkdirSync(dir, { recursive: true });
    for (const [mat, [src, size, fx]] of Object.entries(mats)) {
      let img = sharp(src).resize(size, size, { fit: 'fill' });
      if (fx === 'notitles') img = await noTitles(sharp(await img.png().toBuffer()));
      if (fx === 'no777x') img = await no777x(sharp(await img.png().toBuffer()));
      // FG skins are opaque paint: alpha (if any) is a gloss / reflection mask -> dropped
      const buf = await img.flatten({ background: '#ffffff' }).jpeg({ quality: size > 2048 ? 88 : 90, chromaSubsampling: '4:2:0', mozjpeg: true }).toBuffer();
      fs.writeFileSync(path.join(dir, mat + '.jpg'), buf);
      // 512 px copy for cheap distant / parked copies (earth airports: getLiveryTexture(..., { lo: true }))
      const lo = await sharp(buf).resize(512, 512, { fit: 'fill' }).jpeg({ quality: 85, mozjpeg: true }).toBuffer();
      fs.writeFileSync(path.join(dir, mat + '_lo.jpg'), lo);
      bytes += buf.length + lo.length;
      console.log(ac, id, mat, size, (buf.length / 1e6).toFixed(2) + ' MB');
    }
  }
}
console.log('total', (bytes / 1e6).toFixed(1), 'MB');
