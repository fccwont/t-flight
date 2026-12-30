// The paints of other players' aircraft: node tools/native/matecoats.mjs [id ...]   -> native/data/paints/mates/*.jpg|png and native/data/paints/mates.txt
//   model;paint;picture,picture,...    the pictures of up_<id> / dn_<id> (native/data/fly/list.txt) in this paint, in the same order
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const all = new Map(); for (const l of fs.readFileSync('native/data/paints/list.txt', 'utf8').split('\n')) { const w = l.trim().split(';'); if (w.length === 5 && !['show', 'mate'].includes(w[0])) { if (!all.has(w[0])) all.set(w[0], []); if (w[1] !== 'default') all.get(w[0]).push(w[1]); } }
const ids = process.argv.slice(2).length ? process.argv.slice(2) : [...all.keys()], tmp = '_dbg/out/coats', out = 'native/data/paints/mates', file = 'native/data/paints/mates.txt'; fs.mkdirSync(out, { recursive: true });
const models = new Map(fs.readFileSync('native/data/fly/list.txt', 'utf8').split('\n').filter((l) => l.startsWith('model ')).map((l) => [l.split(' ')[1], l.trim().split(' ').slice(2).map((w) => w.split(':')[0])]));
const list = new Map(fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => [l.split(';').slice(0, 2).join(';'), l]) : []);
for (const id of ids) {
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const t = Date.now(), r = spawnSync(process.execPath, ['tools/native/page.mjs', 'tools/native/fly.html', `fly.coats('${id}', ${JSON.stringify(all.get(id) || [])})`, '500'], { env: { ...process.env, OUT: tmp }, encoding: 'utf8' }), line = r.stdout.trim().split('\n').pop();
  let got; try { got = JSON.parse(line); } catch { console.log(id, 'FAILED', (r.stdout + r.stderr).slice(0, 600)); continue; }
  let n = 0; const bad = [];
  for (const [model, paint, files] of got) {
    const own = models.get(model) || [];
    if (!paint) { if (own.join() !== files.join()) bad.push(`${model}: ${files} instead of ${own}`); continue; }
    if (files.length !== own.length || bad.some((b) => b.startsWith(model + ':'))) { bad.push(`${model} ${paint}: ${files.length} pictures`); continue; }
    for (const f of files) fs.copyFileSync(path.join(tmp, f), path.join(out, f)); list.set(`${model};${paint}`, `${model};${paint};${files.join(',')}`); n++;
  }
  console.log(id, n, 'of', (got.length - 2), 'in', ((Date.now() - t) / 1000).toFixed(0), 's', bad.slice(0, 4).join(' | '));
  fs.writeFileSync(file, [...list.values()].join('\n') + '\n');
}
const used = new Set([...list.values()].flatMap((l) => l.split(';')[2].split(','))); for (const f of fs.readdirSync(out)) if (!used.has(f)) fs.rmSync(path.join(out, f));
fs.rmSync(tmp, { recursive: true, force: true }); console.log((fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0) / 1e6).toFixed(1) + ' MB');
