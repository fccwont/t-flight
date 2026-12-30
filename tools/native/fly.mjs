// Aircraft flown by others and missiles for the native program: node tools/native/fly.mjs [id ...]   -> native/data/fly/<id>.gz, pictures, list.txt
// (first word range, tanker, carrier, chutes: something else; mates: up_<id> and dn_<id>, the aircraft of other players)
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { spawnSync } from 'node:child_process';
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['su35', 'mig29'], tmp = '_dbg/out/fly', out = 'native/data/fly';
fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true }); fs.mkdirSync(out, { recursive: true });
const r = spawnSync(process.execPath, ['tools/native/page.mjs', 'tools/native/fly.html', `fly.packs(${JSON.stringify(ids)})`, '100'], { env: { ...process.env, OUT: tmp }, encoding: 'utf8' }); console.log((r.stdout + r.stderr).trim());
if (r.status || /FAILED|error/.test(r.stdout)) process.exit(1);
// models made earlier stay in the list
const list = new Map(fs.existsSync(`${out}/list.txt`) ? fs.readFileSync(`${out}/list.txt`, 'utf8').split('\n').filter((l) => /^(model|box) /.test(l)).map((l) => [l.split(' ')[1] + (l[0] === 'b' ? ' box' : ''), l]) : []);
for (const f of fs.readdirSync(tmp)) if (f.endsWith('.map')) fs.writeFileSync(`${out}/${f}.gz`, zlib.gzipSync(fs.readFileSync(path.join(tmp, f)), { level: 9 }));
for (const f of fs.readdirSync(tmp)) { if (/\.(png|jpg)$/.test(f)) fs.copyFileSync(path.join(tmp, f), path.join(out, f)); else if (f.endsWith('.json')) { const m = JSON.parse(fs.readFileSync(path.join(tmp, f), 'utf8')); fs.writeFileSync(`${out}/${m.id}.gz`, zlib.gzipSync(fs.readFileSync(path.join(tmp, m.id + '.fly')), { level: 9 })); list.set(m.id, ['model', m.id, ...m.pictures.map((p) => `${p.file}:${p.repeat}:${p.plain}`)].join(' ')); if (m.box) list.set(m.id + ' box', ['box', m.id, ...m.box.map((v) => +v.toFixed(3))].join(' ')); } }
fs.writeFileSync(`${out}/list.txt`, [...list.values()].join('\n') + '\n');
const used = new Set([...list.values()].flatMap((l) => l.split(' ').slice(2).map((w) => w.split(':')[0]))); for (const f of fs.readdirSync(out)) if (/\.(png|jpg)$/.test(f) && !used.has(f) && f !== 'cvn_top.png') fs.rmSync(path.join(out, f)); // (pictures of models that were made anew)
console.log(fs.readFileSync(`${out}/list.txt`, 'utf8') + (fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0) / 1e6).toFixed(1) + ' MB');
