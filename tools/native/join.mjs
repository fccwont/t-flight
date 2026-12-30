// Puts the pieces of a recorded frame together: node tools/native/join.mjs <name>  (_dbg/out/<name>.000 ... -> native/data/frames/<name>.tfc)
// The file is a row of chunks: tag (4 letters), number of 32 bit words, words. See tools/native/capture.js for what is in them.
import fs from 'node:fs';
const name = process.argv[2], dir = '_dbg/out', parts = fs.readdirSync(dir).filter((f) => f.startsWith(name + '.') && /\.\d{3}$/.test(f)).sort();
fs.mkdirSync('native/data/frames', { recursive: true });
const out = `native/data/frames/${name}.tfc`, fd = fs.openSync(out, 'w');
for (const p of parts) { fs.writeSync(fd, fs.readFileSync(`${dir}/${p}`)); fs.rmSync(`${dir}/${p}`); }
fs.closeSync(fd);
const b = fs.openSync(out, 'r'), h = Buffer.alloc(8), count = {}, size = {}; let at = 0; const all = fs.fstatSync(b).size;
while (at < all) { fs.readSync(b, h, 0, 8, at); const t = h.toString('latin1', 0, 4), n = h.readUInt32LE(4); count[t] = (count[t] || 0) + 1; size[t] = (size[t] || 0) + n * 4; at += 8 + n * 4; }
console.log(out, (all / 1e6).toFixed(0), 'MB', at === all ? '' : 'BROKEN', Object.keys(count).map((t) => `${t.trim()} ${count[t]} (${(size[t] / 1e6).toFixed(1)} MB)`).join(', '));
