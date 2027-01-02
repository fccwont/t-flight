// Aircraft for the page where one is chosen, and the pictures of their cards: node tools/native/show.mjs [id ...]   -> native/data/show/{<id>.gz, card_<id>.png, s_*.jpg|png, list.txt}
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { spawnSync } from 'node:child_process';
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['f22', 'f15', 'f16', 'f14', 'f18', 'a10', 'mig29', 'su35', 'b2', 'f117', 'sr71', 'a400', 'c17'], tmp = '_dbg/out/show', out = 'native/data/show';
fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true }); fs.mkdirSync(out, { recursive: true });
const r = spawnSync(process.execPath, ['tools/native/page.mjs', 'tools/native/fly.html', `fly.shows(${JSON.stringify(ids)}, ${+(process.env.MOST || 1024)})`, '110'], { env: { ...process.env, OUT: tmp }, encoding: 'utf8' }); console.log((r.stdout + r.stderr).trim());
if (r.status || /FAILED|error/.test(r.stdout)) process.exit(1);
const list = new Map(fs.existsSync(`${out}/list.txt`) ? fs.readFileSync(`${out}/list.txt`, 'utf8').split('\n').filter((l) => l.startsWith('model ')).map((l) => [l.split(' ')[1], l]) : []);
for (const f of fs.readdirSync(tmp)) { if (/\.(png|jpg)$/.test(f)) fs.copyFileSync(path.join(tmp, f), path.join(out, f)); else if (f.endsWith('.json')) { const m = JSON.parse(fs.readFileSync(path.join(tmp, f), 'utf8')); fs.writeFileSync(`${out}/${m.id}.gz`, zlib.gzipSync(fs.readFileSync(path.join(tmp, m.id + '.show')), { level: 9 })); list.set(m.id, ['model', m.id, ...m.pictures.map((p) => `${p.file}:${p.plain}`)].join(' ')); } }
fs.writeFileSync(`${out}/list.txt`, [...list.values()].join('\n') + '\n');
const used = new Set([...list.values()].flatMap((l) => l.split(' ').slice(2).map((w) => w.split(':')[0]))); for (const f of fs.readdirSync(out)) if (f.startsWith('s_') && !used.has(f)) fs.rmSync(path.join(out, f)); // (pictures of models that were made anew)
console.log((fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0) / 1e6).toFixed(1) + ' MB'); fs.rmSync(tmp, { recursive: true, force: true });
