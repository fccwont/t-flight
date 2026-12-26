// SGI .rgb/.rgba -> .png next to it (FlightGear textures; sharp cannot read SGI). Usage: node tools/gltf/sgi2png.mjs <dir>
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(process.argv[2]).filter((f) => /\.(rgb|rgba|sgi)$/i.test(f))) {
  const out = f.replace(/\.(rgb|rgba|sgi)$/i, '.png');
  if (fs.existsSync(out)) continue;
  const b = fs.readFileSync(f);
  if (b.readUInt16BE(0) !== 474) { console.log('not SGI', f); continue; }
  const rle = b[2], bpc = b[3], xs = b.readUInt16BE(6), ys = b.readUInt16BE(8), zs = b.readUInt16BE(10);
  if (bpc !== 1) { console.log('bpc', bpc, f); continue; }
  const ch = new Uint8Array(xs * ys * zs);
  if (!rle) b.copy(Buffer.from(ch.buffer), 0, 512, 512 + ch.length);
  else {
    const n = ys * zs;
    for (let i = 0; i < n; i++) {
      let o = b.readUInt32BE(512 + i * 4), k = i * xs;
      const end = k + xs;
      while (k < end) {
        const c = b[o++], cnt = c & 0x7f;
        if (!cnt) break;
        if (c & 0x80) { for (let j = 0; j < cnt; j++) ch[k++] = b[o++]; } else { const v = b[o++]; for (let j = 0; j < cnt; j++) ch[k++] = v; }
      }
    }
  }
  const C = zs === 2 ? 4 : zs === 1 ? 3 : zs, px = Buffer.alloc(xs * ys * C);
  for (let y = 0; y < ys; y++) for (let x = 0; x < xs; x++) {
    const d = ((ys - 1 - y) * xs + x) * C, s = y * xs + x;
    const g = (z) => ch[z * xs * ys + s];
    if (zs === 1) { px[d] = px[d + 1] = px[d + 2] = g(0); }
    else if (zs === 2) { px[d] = px[d + 1] = px[d + 2] = g(0); px[d + 3] = g(1); }
    else for (let z = 0; z < zs; z++) px[d + z] = g(z);
  }
  await sharp(px, { raw: { width: xs, height: ys, channels: C } }).png().toFile(out);
  console.log('png', path.basename(out), xs, ys, zs);
}
