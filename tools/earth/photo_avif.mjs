// Smaller photo layer for the installer: scenery/earth/<TILE>/photo/*.jpg -> _release/avif/<TILE>/*.avif (about a third of
// the size; the browser decodes AVIF itself). Resumable, runs below normal priority. usage: node tools/earth/photo_avif.mjs [jobs] [TILE ...]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module';
const J = +(process.argv[2] || 4); process.env.UV_THREADPOOL_SIZE = String(J + 2); os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
const sharp = createRequire(new URL('../gltf/', import.meta.url))('sharp'); sharp.concurrency(1); sharp.cache(false);
const ROOT = path.resolve(import.meta.dirname, '../..'), SRC = path.join(ROOT, 'scenery/earth'), OUT = path.join(ROOT, '_release/avif'), only = process.argv.slice(3);
const jobs = [];
for (const t of fs.readdirSync(SRC).filter((d) => /^[NS]\d\d[EW]\d\d\d$/.test(d) && (!only.length || only.includes(d)))) {
  const d = path.join(SRC, t, 'photo'); if (!fs.existsSync(d)) continue; fs.mkdirSync(path.join(OUT, t), { recursive: true });
  const have = new Set(fs.readdirSync(path.join(OUT, t))); for (const f of fs.readdirSync(d)) if (f.endsWith('.jpg') && !have.has(f.replace('.jpg', '.avif'))) jobs.push([path.join(d, f), path.join(OUT, t, f.replace('.jpg', '.avif'))]);
}
let k = 0, inB = 0, outB = 0; const t0 = Date.now(); console.log(jobs.length, 'pictures to do');
await Promise.all(Array.from({ length: J }, async () => {
  while (k < jobs.length) {
    const [a, b] = jobs[k++], s = fs.statSync(a).size, ov = a.endsWith('ov.jpg');
    const q = ov ? 44 : Math.round(47 - 5 * Math.min(1, Math.max(0, (s / 1000 - 20) / 40))); // busy ground hides more loss
    const buf = await sharp(a).avif({ quality: q, effort: 2, chromaSubsampling: '4:2:0' }).toBuffer(); fs.writeFileSync(b + '.tmp', buf); fs.renameSync(b + '.tmp', b);
    inB += s; outB += buf.length; if (k % 500 === 0) console.log(`${k}/${jobs.length}  ${(inB / 1e6).toFixed(0)} -> ${(outB / 1e6).toFixed(0)} MB (${((outB / inB) * 100).toFixed(1)} %)  ${((Date.now() - t0) / k).toFixed(0)} ms each, ${(((Date.now() - t0) / k) * (jobs.length - k) / 60000).toFixed(0)} min left`);
  }
}));
console.log('ready', (outB / 1e6).toFixed(0), 'MB');
